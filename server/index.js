import express from 'express';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync, mkdirSync, writeFileSync, readdirSync, statSync, readFileSync, unlinkSync, appendFileSync, openSync, readSync, closeSync, rmSync, renameSync } from 'fs';
import { createHash, createHmac } from 'crypto';
import https from 'https';
import multer from 'multer';
// Migración de datos viejos → DATA_DIR (solo si hay que mover algo; el
// import de database.js abre la DB así que debe correr ANTES)
import './migrate-data.js';
import db, { DATA_DIR } from './database.js';
import { analyzeTemplate, validateTemplate, REQUIRED_TAGS } from './ragValidator.js';
import { DEFAULT_PUBLIC_URL } from './ssr/catalogo-ssr.js';
import { leerDatosWeb, traeDatosWeb, llenarDatosWeb } from './ssr/sitePlans.js';
import { moduleMetadataUnicos } from './composer/ids.js';
import { aplicarPaletaVestimentaADocumento, parsearPaleta } from '../shared/vestimentaPaleta.js';
import { startBatch, getBatchStatus, requestStop } from './moduleGeneratorBatch.js';
import demoSetRoutes from './demoSetRoutes.js'; // Demo de sets sin IA (proceso independiente)
// RAG Visual (rack de imágenes): proceso ALTERNO al RAG Modular. Import estático:
// el servicio solo lee admin_config/visual_rag_items y aísla su almacenamiento.
import * as visualRack from './visualRackService.js';
import * as freeImageService from './freeImageService.js';
import { leerDemoEsLimpia, obtenerDemoParaLang, asegurarDemoEn, repararDemosCatalogo, eventoDeItem } from './demoEnService.js';

// URL pública canónica del generador: env PUBLIC_URL o el subdominio nativo.
// SEO (canonical, og:url, sitemap, robots) siempre emite URLs absolutas de
// generador.invitacionesmodernas.com aunque la env no esté configurada.
const getPublicUrl = () => String(process.env.PUBLIC_URL || DEFAULT_PUBLIC_URL).replace(/\/+$/, '');
import {
  analyzeModule,
  validateModule,
  extractModuleMetadata,
  generateModuleIdFromFilename,
  generateStyleName,
  KNOWN_MODULE_TYPES,
  normalizeModuleType
} from './ragModuleValidator.js';
import { normalizeCategory } from './geminiService.js';
import { parseHTML } from 'linkedom';
import { processModuleUploadFile } from './ragUploadService.js';
import { resolveSchema, adaptarVocabularioEvento, eventoKeyDe } from './eventDataSchema.js';
import { NO_SESSION_URL, LOGOUT_URL, destinoSinSesionSeguro } from './noSessionRedirect.js';
import { _ogTokens as screenshotOgTokens } from './screenshotService.js';
import { createComposeRouter } from './composeRoutes.js';
import { leerArchivos, objetoDeInvitacion } from './invitationData.js';
import { APP_ORIGEN, prepararInvitacionPublica } from './rsvp.js';
import { deflateRawSync } from 'zlib';
import {
  isSafeFilename,
  isSafeId,
  isSafeFolderName,
  resolveInside,
  hashPassword,
  verifyPassword,
  randomToken,
  safeEqual,
  rateLimit,
  maskEmail
} from './security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Logger to file
const logFile = path.join(__dirname, 'debug.log');
const log = (msg) => {
  const timestamp = new Date().toISOString();
  const logMsg = `[${timestamp}] ${msg}\n`;
  appendFileSync(logFile, logMsg);
  console.log(msg);
};

const app = express();
// Behind Coolify/Traefik every request arrives from the proxy. Trust one hop in
// production so req.ip (rate limits, logs) is the real client. TRUST_PROXY
// overrides it (number of hops, "loopback", or "false" when exposed directly).
const trustProxy = process.env.TRUST_PROXY;
app.set('trust proxy', trustProxy === undefined
  ? (process.env.NODE_ENV === 'production' ? 1 : false)
  : (trustProxy === 'false' ? false : (Number.isNaN(Number(trustProxy)) ? trustProxy : Number(trustProxy))));
const PORT = process.env.PORT || 3001;
const PUBLIC_URL = process.env.VITE_PUBLIC_URL || `http://localhost:${PORT}`;
const API_BASE_URL = process.env.VITE_API_BASE_URL || 'https://api.invitacionesmodernas.com/api';
// The HMAC secret signs editor session tokens. It must come from the
// environment: a default written in the source code would let anyone who has
// seen the code forge a session for any user. Without the variable, a random
// secret is generated per process (sessions end when the server restarts).
const HMAC_SECRET = process.env.EDITOR_HMAC_SECRET || (() => {
  console.error('⚠️  EDITOR_HMAC_SECRET no está configurado: se usa un secreto aleatorio por proceso. Configúralo en producción.');
  return randomToken(32);
})();
const TOKEN_TTL_DAYS = parseInt(process.env.TOKEN_TTL_DAYS || '7', 10);

const ragUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'text/html' && file.originalname.toLowerCase().endsWith('.html')) {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten archivos .html'));
    }
  },
  limits: { fileSize: 2 * 1024 * 1024 }
});

// RAG Visual: imágenes de referencia para el rack visual (solo imágenes, 8 MB).
const visualImageUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    if (/^image\//.test(file.mimetype)) cb(null, true);
    else cb(new Error('Solo se permiten imágenes'));
  },
  limits: { fileSize: 8 * 1024 * 1024 }
});

const generateInternalToken = (userId) => {
  const issuedAt = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac('sha256', HMAC_SECRET).update(`${userId}|${issuedAt}`).digest('hex');
  return `${userId}|${issuedAt}|${signature}`;
};

// `archivos` (lo que dicen los HTML guardados: datos del evento y última
// edición) solo lo entrega el servicio de invitaciones. El panel y la
// validación de la sesión, que pasan por aquí en cada petición, no leen archivos.
const getPlanWithInvitation = (plan, userId, { archivos = null } = {}) => {
  // Destacada = la única publicada (is_active = 1). Un borrador o una guardada
  // nunca se muestran como destacada: el panel las lista en sus secciones.
  const active = db.prepare(
    'SELECT * FROM invitations WHERE user_id = ? AND purchase_id = ? AND is_active = 1 LIMIT 1'
  ).get(userId, plan.purchase_id);

  const rawPlanInvitations = db.prepare(
    'SELECT * FROM invitations WHERE user_id = ? AND purchase_id = ? ORDER BY created_at DESC'
  ).all(userId, plan.purchase_id);

  const planInvitations = rawPlanInvitations.map(inv => {
    const filePath = join(storagePath, userId.toString(), inv.filename);
    let leido = null;
    let size = 0;
    try {
      if (existsSync(filePath)) {
        leido = archivos ? (archivos.get(inv.id) || null) : null;
        size = leido ? leido.size : statSync(filePath).size;
      }
    } catch (e) {}
    const borrador = infoBorrador(userId, inv.filename);
    return objetoDeInvitacion({
      fila: {
        ...inv,
        has_draft: borrador ? 1 : 0,
        draft_updated_at: borrador ? borrador.updated_at : null
      },
      public_url: enlacePublico(inv.slug),
      purchase_id: inv.purchase_id || plan.purchase_id,
      plan_slug: inv.plan_slug || plan.plan_slug,
      size,
      created_at: inv.created_at || null,
      archivo: leido
    });
  });

  return {
    id: plan.id,
    purchase_id: plan.purchase_id,
    plan_slug: plan.plan_slug,
    plan_name: plan.plan_name,
    invites_included: plan.invites_included,
    invites_used: plan.invites_used,
    generation_credits: plan.generation_credits,
    generation_used: plan.generation_used,
    iteration_credits: plan.iteration_credits,
    iteration_used: plan.iteration_used,
    generation_available: Math.max(0, plan.generation_credits - plan.generation_used),
    iteration_available: Math.max(0, plan.iteration_credits - plan.iteration_used),
    invites_available: Math.max(0, plan.invites_included - plan.invites_used),
    has_invitation: !!active,
    // El mismo objeto que el de su lista: los datos no pueden diferir según la ruta.
    active_invitation: active ? (planInvitations.find((inv) => inv.id === active.id) || null) : null,
    plan_invitations: planInvitations
  };
};

const activateInvitation = (userId, purchaseId, invitationId) => {
  db.prepare('UPDATE invitations SET is_active = 0 WHERE user_id = ? AND purchase_id = ?').run(userId, purchaseId);
  // Una invitación destacada siempre queda como guardada (nunca como borrador).
  db.prepare("UPDATE invitations SET is_active = 1, status = 'saved' WHERE id = ?").run(invitationId);
};

const validateInternalToken = (token) => {
  const parts = token.split('|');
  if (parts.length !== 3) return null;

  const [userId, issuedAt, signature] = parts;
  if (!userId || !issuedAt || !signature) return null;

  const expected = createHmac('sha256', HMAC_SECRET).update(`${userId}|${issuedAt}`).digest('hex');
  if (!safeEqual(signature, expected)) return null;

  const issuedAtNum = parseInt(issuedAt, 10);
  const expiresAt = issuedAtNum + TOKEN_TTL_DAYS * 24 * 60 * 60;
  if (Math.floor(Date.now() / 1000) > expiresAt) return null;

  const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);
  if (!user) return null;

  // El plan más reciente (compra con número mayor) va primero: es el que el
  // panel y el editor toman por defecto.
  alinearPlanesConLaLista(userId);
  const rawPlans = db.prepare('SELECT * FROM user_plans WHERE user_id = ? ORDER BY CAST(purchase_id AS INTEGER) DESC, id DESC').all(userId);
  const plans = rawPlans.map(p => getPlanWithInvitation(p, userId));

return {
    id: parseInt(user.user_id) || user.user_id,
    name: user.name,
    email: user.email || null,
    role_name: user.role_name || 'user',
    plans
  };
};

app.use(cors({
  origin: ['https://generador.invitacionesmodernas.com', 'http://localhost:3002', 'http://localhost:3001'],
  credentials: true,
  exposedHeaders: ['Set-Cookie']
}));
// Gzip para TODO (JSON del admin, HTML de invitaciones de varios MB, SSR del
// catálogo): sin esto, respuestas de MB viajan sin comprimir y la carga se
// siente eterna en conexiones normales.
app.use(compression({
  level: 6,
  threshold: 1024,
  // Las fotos (JPEG/WebP/PNG…) ya están comprimidas: no se vuelven a comprimir.
  filter: (req, res) => (/\.(?:jpe?g|webp|png|gif|avif|ico|woff2?)$/i.test(req.path) ? false : compression.filter(req, res))
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(cookieParser());
app.disable('x-powered-by');
// Basic security headers for every response.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
// Keep one bad request from taking the whole process down: log unhandled
// promise rejections instead of letting Node exit.
process.on('unhandledRejection', (reason) => {
  console.error('❌ Unhandled promise rejection:', reason instanceof Error ? reason.message : reason);
});

const imgPath = join(__dirname, '..', 'img');
app.use('/img', express.static(imgPath));
// El logo del marco de las páginas públicas (encabezado y pie). Su dirección
// trae la versión del archivo (?v=…), así que los navegadores lo guardan un mes.
app.use('/brand', express.static(join(__dirname, 'ssr', 'brand'), { immutable: true, maxAge: '30d', index: false }));

app.get('/api/images/:folder/list', (req, res) => {
  const folder = String(req.params.folder || '').normalize('NFC');
  const folderPath = isSafeFolderName(folder) ? resolveInside(imgPath, folder) : null;

  if (!folderPath || !existsSync(folderPath)) {
    return res.json({ images: [] });
  }

  try {
    const files = readdirSync(folderPath)
      .filter(f => /\.(jpg|jpeg|png|webp|gif)$/i.test(f));
    res.json({ images: files });
  } catch (err) {
    res.json({ images: [] });
  }
});

const storagePath = join(DATA_DIR, 'storage', 'users');
const historicoPath = join(DATA_DIR, 'storage', 'historico');
// Invitation HTML is never served as a static file: drafts in storage/users and
// copies in storage/historico contain families' names and addresses. Public
// sharing goes through /i/:slug (active invitations only) and the catalog routes.
app.use('/storage', (req, res, next) => (/\.html?$/i.test(req.path) ? res.status(404).end() : next()));
app.use('/storage', express.static(storagePath));
app.use('/storage/historico', express.static(historicoPath));
// RAG Visual: biblioteca de imágenes de referencia (público para el rack del cliente).
app.use('/storage/visual-rag', express.static(join(DATA_DIR, 'storage', 'visual-rag')));
// Imágenes generadas de los diseños del catálogo (foto del héroe e imagen para
// compartir). Sus direcciones llevan la fecha del archivo: caché larga.
const cacheImagenes = { maxAge: '365d', immutable: true };
app.use('/storage/hero', express.static(join(DATA_DIR, 'storage', 'hero'), cacheImagenes));
app.use('/storage/og', express.static(join(DATA_DIR, 'storage', 'og'), cacheImagenes));
app.get('/storage/og/*', (req, res) => res.status(404).end());

// Demo de sets: generación demo SIN IA, proceso aparte que no toca el flujo agéntico.
app.use('/api/demo-set', demoSetRoutes);

const INVITATION_CSP = "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms";
// Vista integrada en la app de invitaciones (?embed=true): la app puede ser la
// página que la contenga. Sin X-Frame-Options, que la bloquearía.
const INVITATION_CSP_EMBED = INVITATION_CSP + "; frame-ancestors 'self' " + APP_ORIGEN;
const sendInvitationHtml = (res, html, { noindex = true, embed = false } = {}) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy', embed ? INVITATION_CSP_EMBED : INVITATION_CSP);
  if (noindex) res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  // La confirmación de asistencia se retira del HTML aquí, en la capa común:
  // así también las invitaciones guardadas antes del cambio quedan sin formulario.
  res.send(moduleMetadataUnicos(prepararInvitacionPublica(html, { embed })));
};

mkdirSync(join(DATA_DIR, 'storage', 'users'), { recursive: true });

const ensureUserFolder = (userId) => {
  const userFolder = join(storagePath, userId);
  if (!existsSync(userFolder)) {
    mkdirSync(userFolder, { recursive: true });
  }
  return userFolder;
};

// El borrador de una invitación ya guardada/destacada se guarda aparte
// (<archivo>.html.draft): su enlace público y su versión guardada no cambian
// hasta que la persona pulsa "Guardar". Extensión .draft para que los listados
// que buscan *.html no lo confundan con otra invitación.
const rutaBorrador = (userId, filename) => join(storagePath, String(userId), `${filename}.draft`);

const infoBorrador = (userId, filename) => {
  const ruta = rutaBorrador(userId, filename);
  try {
    if (!existsSync(ruta)) return null;
    const st = statSync(ruta);
    return { updated_at: st.mtime.toISOString().replace(/\.\d{3}Z$/, 'Z'), mtimeMs: st.mtimeMs };
  } catch {
    return null;
  }
};

// Escritura atómica para que un corte de luz no deje un borrador a medias.
const escribirAtomico = (ruta, contenido) => {
  const temporal = `${ruta}.tmp`;
  writeFileSync(temporal, contenido, 'utf-8');
  try {
    renameSync(temporal, ruta);
  } catch (error) {
    try { unlinkSync(temporal); } catch { /* noop */ }
    throw error;
  }
};

// Enlace público de una invitación: <evento>-de-<festejados>-<sufijo>, por
// ejemplo "boda-de-ana-y-luis-7k2q" o "baby-shower-de-mariana-7k2q"; sin
// nombres, "boda-7k2q". El sufijo corto evita repeticiones y que alguien
// adivine el enlace de una invitación privada (trae nombres, fechas y
// direcciones). Se elige al crear la invitación y ya no cambia: quien lo haya
// recibido lo sigue viendo. Los enlaces anteriores (/i/boda-7k2q) siguen
// funcionando.
const RUTA_DE_EVENTO = {
  boda: 'boda', boda_gay_h: 'boda', boda_gay_m: 'boda', xv: 'xv-anos', bautizo: 'bautizo',
  comunion: 'primera-comunion', confirmacion: 'confirmacion', cumpleanos: 'cumpleanos',
  baby_shower: 'baby-shower', otro: 'evento'
};
const textoDeEnlace = (texto) => String(texto || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');

/** "ana-y-luis" a partir de los festejados; "" si no hay ninguno. Solo el primer nombre. */
const festejadosDeEnlace = (festejados) => {
  const nombres = (Array.isArray(festejados) ? festejados : [festejados])
    .flatMap((n) => String(n || '').split(/\s*(?:,|;| y | & )\s*/i))
    .map((n) => textoDeEnlace(n.trim().split(/\s+/)[0]))
    .filter(Boolean);
  const unicos = [...new Set(nombres)].slice(0, 2);
  return unicos.join('-y-').slice(0, 40).replace(/-y-$/, '');
};

const generateSlug = (eventType, timestamp, festejados) => {
  const clave = eventoKeyDe(eventType);
  const evento = RUTA_DE_EVENTO[clave] || textoDeEnlace(eventType) || 'invitacion';
  const nombres = festejadosDeEnlace(festejados);
  const shortId = Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, '0');
  return `${evento}${nombres ? `-de-${nombres}` : ''}-${shortId}`;
};

// En la raíz del sitio solo se buscan invitaciones con direcciones cortas en
// minúsculas con guiones ("boda-7k2q", "boda-de-ana-y-luis-7k2q"): archivos y
// demás direcciones pasan a la aplicación sin consultar nada.
const RX_FORMA_DE_ENLACE = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;
// Enlace público para mostrar o compartir (sin la carpeta /i/ de antes).
const enlacePublico = (slug) => `${PUBLIC_URL}/${slug}`;

const validateToken = async (token) => {
  console.log('\n========================================');
  console.log('🔍 VALIDANDO TOKEN DE LARAVEL');
  console.log('========================================');
  
  if (token.includes('|')) {
    console.log('❌ TOKEN LOCAL DETECTADO. ESTOS YA NO SON VÁLIDOS.');
    return null;
  }
  
  // SOLO TOKENS DE LARAVEL SON ACEPTADOS
  try {
    const response = await fetchNoSSL(`${API_BASE_URL}/user`, {
      headers: { 
        'Accept': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    console.log(`📡 Respuesta Laravel: ${response.status}`);

    if (!response.ok) {
      console.log('❌ Token de Laravel inválido');
      return null;
    }

    const user = await response.json();
    console.log(`✅ TOKEN VÁLIDO: usuario ${user.id}`);

    ensureUserInDB({
      id: user.id.toString(),
      name: user.name
    });

    console.log(`✅ Usuario ${user.id} creado/actualizado`);
    console.log('========================================\n');
    
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role_name: user.role || 'user'
    };

  } catch (error) {
    console.log(`❌ ERROR: ${error.message}`);
    console.log('========================================\n');
    return null;
  }
};

const validateLocalToken = (token) => {
  // Formato: "id|hash"
  const tokenParts = token.split('|');
  const userId = tokenParts[0];
  
  if (!userId || !tokenParts[1]) {
    return null;
  }
  
  const stmt = db.prepare('SELECT * FROM local_users WHERE user_id = ?');
  const user = stmt.get(userId);
  
  if (!user) {
    return null;
  }
  
  return {
    id: parseInt(user.user_id),
    name: user.name,
    email: user.email,
    role_name: user.role_name
  };
};

const authMiddleware = async (req, res, next) => {
  const cookieToken = req.cookies?.auth_token;
  const headerToken = req.headers.authorization?.replace('Bearer ', '');
  const token = cookieToken || (headerToken && headerToken !== 'null' && headerToken !== 'undefined' ? headerToken : null);
  
  if (!token) {
    return res.status(401).json({ error: 'No autenticado', code: 'NO_TOKEN' });
  }
  
  let user = null;
  
  if (token.includes('|')) {
    user = validateInternalToken(token);
  } else {
    user = await validateToken(token);
  }
  
  if (!user) {
    return res.status(401).json({ error: 'Token inválido o expirado', code: 'INVALID_TOKEN' });
  }

  req.user = user;
  next();
};

const getUserInvitations = (userId) => {
  const userFolder = join(storagePath, userId);
  
  if (!existsSync(userFolder)) {
    return [];
  }
  
  const invitationsStmt = db.prepare('SELECT * FROM invitations WHERE user_id = ?');
  const dbInvitations = invitationsStmt.all(userId);
  
  const slugMap = new Map();
  dbInvitations.forEach(inv => {
    slugMap.set(inv.filename, inv);
  });
  
  return readdirSync(userFolder)
    .filter(f => f.endsWith('.html'))
    .map(f => {
      const filePath = join(userFolder, f);
      const stats = statSync(filePath);
      const dbData = slugMap.get(f);
      
      let fila = dbData;
      let slug = dbData?.slug;
      if (!slug) {
        slug = generateSlug(dbData?.event_type || 'invitacion', Date.now());
        const insertStmt = db.prepare(
          "INSERT INTO invitations (user_id, filename, slug, event_type, event_domain, event_date, event_time, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'saved')"
        );
        insertStmt.run(userId, f, slug, dbData?.event_type || 'Invitacion', dbData?.event_domain || null, dbData?.event_date || null, dbData?.event_time || null);
        fila = db.prepare('SELECT * FROM invitations WHERE user_id = ? AND filename = ?').get(userId, f) || fila;
      }
      const borrador = infoBorrador(userId, f);
      
      return {
        id: fila?.id,
        filename: f,
        slug,
        publicUrl: `${enlacePublico(slug)}`,
        event_type: fila?.event_type || 'Invitacion',
        event_domain: fila?.event_domain || null,
        event_date: fila?.event_date || null,
        event_time: fila?.event_time || null,
        purchase_id: fila?.purchase_id || null,
        plan_slug: fila?.plan_slug || null,
        is_active: fila?.is_active || 0,
        status: fila?.status === 'draft' ? 'draft' : 'saved',
        has_draft: borrador ? 1 : 0,
        draft_updated_at: borrador ? borrador.updated_at : null,
        created_at: stats.birthtime.toISOString(),
        size: stats.size
      };
    })
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
};

const syncUserInvitationsCount = (userId) => {
  const userFolder = join(storagePath, userId);
  let actualCount = 0;
  
  if (existsSync(userFolder)) {
    actualCount = readdirSync(userFolder).filter(f => f.endsWith('.html')).length;
  }
  
  const stmt = db.prepare('SELECT invitations_count FROM users WHERE user_id = ?');
  const user = stmt.get(userId);
  
  if (user && user.invitations_count !== actualCount) {
    const updateStmt = db.prepare('UPDATE users SET invitations_count = ? WHERE user_id = ?');
    updateStmt.run(actualCount, userId);
  }
  
  return actualCount;
};

// Laravel y el generador no escriben igual el código del plan (Laravel:
// "catalog", "creative"…; generador: "catalogo", "creativa"…). Si no se
// igualan, el plan se guarda con otro código y el panel lo muestra como
// "Básico". Se traduce siempre al código del generador.
const EQUIVALENCIAS_DE_PLAN = {
  catalog: 'catalogo', catalogs: 'catalogo', catalogue: 'catalogo',
  creative: 'creativa', creativo: 'creativa',
  basico: 'basic', básico: 'basic', basica: 'basic',
  estandar: 'standard', estándar: 'standard',
  premium: 'premium', catalogo: 'catalogo', creativa: 'creativa', basic: 'basic', standard: 'standard'
};
const normalizarPlanSlug = (item) => {
  const dicho = String(item?.metadata?.plan_slug || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (EQUIVALENCIAS_DE_PLAN[dicho]) return EQUIVALENCIAS_DE_PLAN[dicho];
  // Sin código (o con uno desconocido): se deduce por el nombre del artículo.
  const nombre = String(item?.item_name || item?.description || '').toLowerCase();
  if (/cat[aá]log/.test(nombre)) return 'catalogo';
  if (/creativ/.test(nombre)) return 'creativa';
  if (/premium/.test(nombre)) return 'premium';
  if (/est[aá]ndar/.test(nombre)) return 'standard';
  if (/b[aá]sic/.test(nombre)) return 'basic';
  return dicho || 'basic';
};

// Un mismo plan puede estar en la lista del administrador con el código de
// Laravel o con el del generador. Se elige el que exista: primero el código que
// manda Laravel, luego su equivalente y por último el que se deduce del nombre
// del artículo. Si se traduce siempre al del generador y el administrador tiene
// el plan con el otro, no se encuentra y el cliente queda con los valores por
// defecto (5 generaciones y 10 cambios) en vez de los configurados.
const FAMILIAS_DE_PLAN = [
  ['catalogo', 'catalog', 'catalogs', 'catalogue'],
  ['creativa', 'creativo', 'creative'],
  ['basic', 'basico', 'básico', 'basica'],
  ['standard', 'estandar', 'estándar'],
  ['premium']
];
const codigoDePlan = (item) => String(item?.metadata?.plan_slug || '').trim().toLowerCase().replace(/\s+/g, '_');
const familiaDe = (codigo) => FAMILIAS_DE_PLAN.find((f) => f.includes(codigo));
const candidatosDePlan = (item) => {
  const dicho = codigoDePlan(item);
  let inicial = dicho;
  // Sin código (o con uno que no es de un plan conocido): se deduce por el
  // nombre del artículo, como antes.
  if (!familiaDe(dicho) && /cat[aá]log|creativ|premium|est[aá]ndar|b[aá]sic/i.test(String(item?.item_name || item?.description || ''))) inicial = normalizarPlanSlug(item);
  const out = dicho ? [dicho] : [];
  if (inicial) {
    out.push(inicial);
    const familia = familiaDe(inicial);
    if (familia) out.push(...familia);
  }
  return [...new Set(out)];
};
/** El plan de la lista del administrador que corresponde a una compra; si no hay ninguno, el código de antes y sin configuración. */
const resolverPlan = (item) => {
  for (const codigo of candidatosDePlan(item)) {
    const config = db.prepare('SELECT * FROM plan_config WHERE plan_slug = ?').get(codigo);
    if (config) return { slug: codigo, config };
  }
  return { slug: normalizarPlanSlug(item), config: null };
};
// Lo que recibe una compra cuyo plan no está en la lista del administrador.
const VALORES_POR_DEFECTO = { invites_included: 1, generation_credits: 5, iteration_credits: 10 };
// Un plan que se asignó con esos valores se reconoce porque quedó con el nombre
// igual al código y con 5 generaciones y 10 cambios. El nombre de un plan de la
// lista no es igual a su código; y si lo fuera, poner lo configurado no cambia nada.
const asignadoPorDefecto = (plan) => plan.plan_name === plan.plan_slug
  && plan.generation_credits === VALORES_POR_DEFECTO.generation_credits
  && plan.iteration_credits === VALORES_POR_DEFECTO.iteration_credits
  && (plan.invites_included ?? 1) === VALORES_POR_DEFECTO.invites_included;
/** Pone un plan del usuario con lo configurado en la lista. Lo que el cliente ya usó no se toca. */
const aplicarPlanDeLaLista = (userId, purchaseId, slug, config) => {
  db.prepare(
    `UPDATE user_plans SET last_synced_at = datetime('now'), plan_slug = ?, plan_name = ?, invites_included = ?, generation_credits = ?, iteration_credits = ?
     WHERE user_id = ? AND purchase_id = ?`
  ).run(slug, config.plan_name || slug, config.invites_included ?? 1, config.generation_credits ?? 5, config.iteration_credits ?? 10, userId, String(purchaseId));
  db.prepare('UPDATE invitations SET plan_slug = ? WHERE user_id = ? AND purchase_id = ?').run(slug, userId, String(purchaseId));
};
// Los planes del usuario que se asignaron con los valores por defecto pasan a
// lo configurado: si su código no está en la lista, al plan que le corresponde;
// y si el administrador da de alta ese plan más tarde, a lo que tenga configurado.
// Así se corrige también al entrar con una sesión ya abierta.
const alinearPlanesConLaLista = (userId) => {
  try {
    const planes = db.prepare('SELECT purchase_id, plan_slug, plan_name, invites_included, generation_credits, iteration_credits FROM user_plans WHERE user_id = ?').all(userId);
    for (const plan of planes) {
      if (!plan.plan_slug) continue;
      const enLaLista = !!db.prepare('SELECT 1 FROM plan_config WHERE plan_slug = ?').get(plan.plan_slug);
      if (enLaLista && !asignadoPorDefecto(plan)) continue;
      const { slug, config } = resolverPlan({ metadata: { plan_slug: plan.plan_slug } });
      if (!config) continue;
      aplicarPlanDeLaLista(userId, plan.purchase_id, slug, config);
      console.log(`🔧 Plan de la compra ${plan.purchase_id} alineado con "${slug}" de la lista de planes (antes "${plan.plan_slug}")`);
    }
  } catch (e) {
    console.warn('No se pudieron alinear los planes con la lista del administrador:', e.message);
  }
};

/**
 * ✅ Sincroniza planes del usuario desde Laravel billing/history
 * Se ejecuta AUTOMATICAMENTE despues de CUALQUIER login
 * Cumplimiento 100% con README_BILLING_HISTORY.md
 */
const syncUserPlansFromBilling = async (userId, token) => {
  try {
    console.log(`🔄 Sincronizando planes para usuario ${userId}...`);
    
    if (!token) {
      throw new Error('Token no disponible para sincronizar planes');
    }

    // 1. Consultar historial de billing a Laravel
    const response = await fetchNoSSL(`${API_BASE_URL}/billing/history`, {
      headers: {
        'Accept': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      throw new Error(`Laravel respondió ${response.status}`);
    }

    const billingData = await response.json();
    
    if (!billingData.data || !Array.isArray(billingData.data)) {
      throw new Error('Respuesta inválida de billing');
    }

    console.log(`📋 Recibidas ${billingData.data.length} compras para usuario ${userId}`);
    const comprasValidas = new Set();

    // 2. Procesar cada compra válida segun reglas del README
    for (const purchase of billingData.data) {
      console.log(`🔍 Compra ${purchase.id}: payment_status=${purchase.payment_status}, refund_request_status=${purchase.refund_request_status}, is_used=${purchase.is_used}`);

      // Solo procesar compras pagadas sin reembolso (is_used indica que fue asignada, no que deba excluirse)
      if (
        purchase.payment_status !== 'paid' ||
        purchase.refund_request_status !== null
      ) {
        console.log(`⏭️ Compra ${purchase.id} OMITIDA: payment_status=${purchase.payment_status}, refund_request_status=${purchase.refund_request_status}`);
        continue;
      }

      // 3. Obtener datos del plan
      const item = purchase.items?.[0];
      if (!item) continue;

      // 4. El plan de la lista del administrador que corresponde a esta compra
      const { slug: planSlug, config } = resolverPlan(item);
      const planConfig = config || { plan_name: planSlug, ...VALORES_POR_DEFECTO };
      if (!config) console.log(`⚠️ El plan "${planSlug}" (purchase ${purchase.id}) no está en la lista de planes del administrador: se asignan los valores por defecto`);
      comprasValidas.add(String(purchase.id));

      // 5. Un plan por compra. La base no permite dos planes con la misma
      // compra para un usuario, así que dos entradas seguidas (o al mismo
      // tiempo) nunca duplican.
      const existingPlan = db.prepare(
        'SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?'
      ).get(userId, String(purchase.id));

      if (existingPlan) {
        // El plan se asignó con los valores por defecto (su código no estaba en
        // la lista del administrador): se pone lo que dice la lista. Lo que el
        // cliente ya usó no se toca.
        const enLaLista = !!db.prepare('SELECT 1 FROM plan_config WHERE plan_slug = ?').get(existingPlan.plan_slug);
        if (config && (!enLaLista || asignadoPorDefecto(existingPlan))) {
          aplicarPlanDeLaLista(userId, purchase.id, planSlug, planConfig);
          console.log(`🔧 Plan de la compra ${purchase.id} alineado con "${planSlug}" de la lista de planes (antes "${existingPlan.plan_slug}")`);
        } else {
          // Ya existe: no se tocan los créditos usados. Solo se corrige el plan
          // si Laravel lo tiene con otro código o nombre (p. ej. "catalog" → "catalogo").
          db.prepare(
            `UPDATE user_plans SET last_synced_at = datetime('now'), plan_slug = ?, plan_name = ?
             WHERE user_id = ? AND purchase_id = ? AND (plan_slug != ? OR plan_name != ?)`
          ).run(planSlug, planConfig.plan_name || planSlug, userId, String(purchase.id), planSlug, planConfig.plan_name || planSlug);
          console.log(`ℹ️ Plan ${planSlug} (purchase ${purchase.id}) ya existe`);
        }
      } else {
        // La persona compró este plan en Laravel y el generador aún no lo
        // tiene: se le asigna. Solo llega aquí lo que está pagado y sin
        // reembolso (revisado arriba).
        db.prepare(
          `INSERT INTO user_plans (user_id, purchase_id, plan_slug, plan_name, invites_included, invites_used, generation_credits, generation_used, iteration_credits, iteration_used)
           VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, 0)`
        ).run(
          userId, String(purchase.id), planSlug, planConfig.plan_name || planSlug,
          planConfig.invites_included ?? 1, planConfig.generation_credits ?? 5, planConfig.iteration_credits ?? 10
        );
        console.log(`✅ Plan ${planSlug} (purchase ${purchase.id}) asignado al usuario ${userId} (comprado en Laravel)`);
      }
    }

    // 6. Lo que ya NO está contratado en Laravel no se conserva: si una compra
    // fue reembolsada (o Laravel ya no la reporta) y el plan no se ha usado,
    // se retira. (Los planes creados a mano por el admin no tienen número de
    // compra y nunca se tocan aquí.)
    const locales = db.prepare('SELECT * FROM user_plans WHERE user_id = ?').all(userId);
    for (const plan of locales) {
      const esDeLaravel = /^\d+$/.test(String(plan.purchase_id));
      if (!esDeLaravel || comprasValidas.has(String(plan.purchase_id))) continue;
      const usado = (plan.generation_used || 0) > 0 || (plan.iteration_used || 0) > 0 || (plan.invites_used || 0) > 0
        || db.prepare('SELECT 1 FROM invitations WHERE user_id = ? AND purchase_id = ? LIMIT 1').get(userId, plan.purchase_id);
      if (usado) {
        console.log(`⚠️ Compra ${plan.purchase_id} ya no está en Laravel pero el plan se usó: se conserva`);
        continue;
      }
      db.prepare('DELETE FROM user_plans WHERE user_id = ? AND purchase_id = ?').run(userId, plan.purchase_id);
      console.log(`🗑️ Plan de la compra ${plan.purchase_id} retirado: ya no está contratado en Laravel`);
    }

    console.log(`✅ Sincronización completada para usuario ${userId}`);

  } catch (error) {
    console.log(`❌ Error sincronizando planes: ${error.message}`);
    // No lanzar error para no romper el login
  }
};

const ensureUserInDB = (user) => {
  const stmt = db.prepare('SELECT * FROM users WHERE user_id = ?');
  const existing = stmt.get(user.id.toString());
  
  if (!existing) {
    console.log(`✅ Creando NUEVO usuario: ${user.id}`);
    
    const insertStmt = db.prepare(
      'INSERT INTO users (user_id, name, invitations_count, iteration_credits, max_invitations, max_iteration_credits, generation_credits, max_generation_credits) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    
    // 🔥 TODOS LOS USUARIOS EMPIEZAN CON 0 CRÉDITOS POR DEFECTO
    insertStmt.run(user.id.toString(), user.name || 'Usuario', 0, 0, 0, 0, 0, 0);
    
    console.log(`✅ Usuario ${user.id} creado exitosamente en tabla users`);
  } else {
    console.log(`ℹ️ Usuario ${user.id} ya existe en tabla users`);
    
    // Actualizar nombre si es null
    if (!existing.name && user.name) {
      db.prepare('UPDATE users SET name = ? WHERE user_id = ?').run(user.name, user.id.toString());
      console.log(`✅ Nombre de usuario ${user.id} actualizado`);
    }
  }
  
  return user.id.toString();
};

// ==================== PROXY ENDPOINTS (evitan CORS) ====================

// POST /api/auth/login — RETIRADO. Nadie inicia sesión desde el generador:
// la sesión la crea Laravel y llega por /sso/consume. (Antes aquí se aceptaba
// correo y contraseña para la página de prueba "/test", que ya no existe.)
app.post('/api/auth/login', (req, res) => {
  res.status(410).json({ error: 'Para entrar, inicia sesión en invitacionesmodernas.com', url: LOGOUT_URL });
});

// Fetch hacia Laravel. Antes intentaba desactivar la verificación TLS
// (rejectUnauthorized: false); ahora la verificación de certificados queda
// activa y se añade un timeout para que una API caída no cuelgue la petición.
// Se conserva el nombre para no tocar las llamadas existentes.
const LARAVEL_FETCH_TIMEOUT_MS = parseInt(process.env.LARAVEL_FETCH_TIMEOUT_MS || '15000', 10);
const fetchNoSSL = async (url, options = {}) => {
  return fetch(url, { ...options, signal: options.signal || AbortSignal.timeout(LARAVEL_FETCH_TIMEOUT_MS) });
};

// POST /api/auth/issue - SOLO LARAVEL
app.post('/api/auth/issue', rateLimit({ key: 'auth-issue', windowMs: 60 * 1000, max: 30 }), async (req, res) => {
  console.log('\n\n==================================================');
  console.log('📨 PETICIÓN RECIBIDA A /api/auth/issue');
  console.log('==================================================');

  const token = req.headers.authorization?.replace('Bearer ', '');
  
  if (!token) {
    console.log('❌ NO HAY TOKEN EN LA PETICIÓN');
    return res.status(401).json({ error: 'Token requerido' });
  }
  
  console.log('✅ Token de Laravel detectado');
  
  try {
    console.log('🔍 Consultando Laravel issue...');
    const response = await fetchNoSSL(`${API_BASE_URL}/issue`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(req.body)
    });
    
    console.log(`📡 Respuesta Laravel: ${response.status}`);

    if (response.ok) {
      const data = await response.json();
      console.log('✅ Laravel respondió OK con código SSO');
      
      try {
        console.log('\n🔍 Consultando datos del usuario a Laravel...');
        const userResponse = await fetchNoSSL(`${API_BASE_URL}/user`, {
          headers: {
            'Accept': 'application/json',
            'Authorization': `Bearer ${token}`
          }
        });
        
        if (userResponse.ok) {
          const user = await userResponse.json();
          console.log('✅ USUARIO OBTENIDO DE LARAVEL');
          console.log(`   ID: ${user.id}`);
          console.log(`   Email: ${maskEmail(user.email)}`);
          
          // Generar código igual al de Laravel
          const codeHash = createHash('sha256').update(data.code).digest('hex');
          const expiresAt = new Date(Date.now() + 60 * 1000).toISOString();
          
          console.log('\n✅ Guardando código SSO en DB...');
          const insertStmt = db.prepare(`
            INSERT INTO local_sso_codes 
            (user_id, user_name, access_token, code_hash, purpose, expires_at) 
            VALUES (?, ?, ?, ?, ?, ?)
          `);
          
          insertStmt.run(
            user.id.toString(),
            user.name,
            token,
            codeHash,
            'editor',
            expiresAt
          );
          
          console.log('✅ Código SSO guardado exitosamente');
          
          // ✅ CREAR USUARIO AQUI MISMO, ANTES DE DEVOLVER NADA
          console.log('\n✅ CREANDO/ACTUALIZANDO USUARIO EN TABLA USERS...');
          ensureUserInDB({
            id: user.id.toString(),
            name: user.name
          });
          
          console.log('✅ USUARIO CREADO/ACTUALIZADO EXITOSAMENTE');

          // ✅ SINCRONIZAR PLANES AQUI MISMO
          console.log('\n🔄 SINCRONIZANDO PLANES DEL USUARIO...');
          await syncUserPlansFromBilling(user.id.toString(), token);
          console.log('✅ PLANES SINCRONIZADOS EXITOSAMENTE');
        }
      } catch (userError) {
        console.log('⚠️ Error procesando usuario:', userError.message);
      }
      
      console.log('\n✅ Devolviendo código SSO al cliente');
      console.log('==================================================\n');
      return res.status(response.status).json(data);
    }
    
    console.log(`⚠️ Laravel respondió con error ${response.status} en /issue`);
    let errorBody = { error: 'No se pudo emitir el código de acceso' };
    try { errorBody = await response.json(); } catch (e) {}
    return res.status(response.status >= 400 && response.status < 600 ? response.status : 502).json(errorBody);
    
  } catch (error) {
    console.log(`❌ ERROR conectando a Laravel: ${error.message}`);
    // Antes se llamaba a una función inexistente (handleLocalIssue) y la excepción tumbaba el proceso.
    return res.status(502).json({ error: 'Servicio de autenticación no disponible. Intenta de nuevo en unos minutos.' });
  }
});

// POST /api/auth/consume-token - SOLO LARAVEL
app.post('/api/auth/consume-token', async (req, res) => {
  const { code } = req.body;
  
  if (!code) {
    return res.status(400).json({ error: 'Código requerido' });
  }
  
  try {
    const response = await fetchNoSSL(`${API_BASE_URL}/consume-token`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(req.body)
    });
    
    if (response.ok) {
      return res.json(await response.json());
    }
    
    const errorData = await response.json();
    // Si el código ya fue usado o expiró, no hacer fallback (ya fue procesado)
    if (errorData.message?.includes('inválido') || errorData.message?.includes('expirado')) {
      return res.status(401).json(errorData);
    }
    
    // Fallback local solo si Laravel no responde
    return handleLocalConsumeToken(req, res, code);
    
  } catch (error) {
    return handleLocalConsumeToken(req, res, code);
  }
});

// ✅ POST /api/auth/set-token - Guarda token en cookie httpOnly
app.post('/api/auth/set-token', async (req, res) => {
  const { token } = req.body;
  
  if (!token) {
    return res.status(400).json({ error: 'Token requerido' });
  }

  if (token.includes('|')) {
    const userData = validateInternalToken(token);
    if (!userData) {
      return res.status(401).json({ error: 'Token interno inválido' });
    }
    res.cookie('auth_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    });
    return res.json({ success: true });
  }

  try {
    const response = await fetchNoSSL(`${API_BASE_URL}/user`, {
      headers: { 
        'Accept': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      return res.status(401).json({ error: 'Token de Laravel inválido' });
    }

    const user = await response.json();
    const userId = user.id.toString();

    ensureUserInDB({ id: userId, name: user.name });
    await syncUserPlansFromBilling(userId, token);

    const internalToken = generateInternalToken(userId);
    res.cookie('auth_token', internalToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Error de conexión' });
  }
});

// ✅ Endpoint /api/auth/user que el frontend espera - Definido en README_AUTH_API.md
const handleAuthMe = async (req, res) => {
  const token = req.cookies?.auth_token || req.headers.authorization?.replace('Bearer ', '');
  
  if (!token) {
    return res.status(401).json({ message: 'No autenticado' });
  }

  if (token.includes('|')) {
    const userData = validateInternalToken(token);
    
    if (!userData) {
      return res.status(401).json({ message: 'Token inválido o expirado' });
    }
    
    return res.json({ user: userData, authenticated: true });
  }
  
  try {
    const response = await fetchNoSSL(`${API_BASE_URL}/user`, {
      headers: { 
        'Accept': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (response.ok) {
      const data = await response.json();
      ensureUserInDB({ id: data.id.toString(), name: data.name });
      const internalToken = generateInternalToken(data.id.toString());
      res.cookie('auth_token', internalToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
      });
      await syncUserPlansFromBilling(data.id.toString(), token);
      const userData = validateInternalToken(internalToken);
      return res.json({ user: userData, authenticated: true });
    }
    
    return res.status(401).json({ message: 'No autenticado' });
  } catch (error) {
    return res.status(500).json({ message: 'Error de conexión' });
  }
};

app.get('/api/auth/me', handleAuthMe);

// ✅ ¿Hay sesión? Lo preguntan las páginas públicas del catálogo para mostrar
// el enlace "Mis invitaciones". Siempre responde 200 con un sí o un no: el 401
// de /api/auth/me en cada visita de quien no tiene cuenta aparece como error
// en las herramientas de red y de SEO.
app.get('/api/auth/estado', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const token = req.cookies?.auth_token || '';
  const autenticado = !!token && (token.includes('|') ? !!validateInternalToken(token) : true);
  res.json({ authenticated: autenticado });
});

// Alias para compatibilidad
app.get('/api/auth/user', handleAuthMe);

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('auth_token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax'
  });
  res.json({ success: true });
});

// Función para consume-token local
async function handleLocalConsumeToken(req, res, code) {
  console.log('\n\n========================================');
  console.log('🔐 INICIO FLUJO CONSUME-TOKEN');
  console.log('📨 Código SSO recibido');
  console.log('========================================');

  const codeHash = createHash('sha256').update(code).digest('hex');
  const now = new Date().toISOString();
  
  console.log('🔍 Buscando código SSO en DB...');
  
  console.log(`   Fecha actual: ${now}`);

  // Buscar código válido
  const stmt = db.prepare(
    'SELECT * FROM local_sso_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?'
  );
  const codeRecord = stmt.get(codeHash, now);
  
  if (!codeRecord) {
    console.log('❌ CÓDIGO NO ENCONTRADO O EXPIRADO');
    console.log('========================================\n');
    return res.status(401).json({ message: 'Código inválido o expirado' });
  }
  
  console.log('✅ CÓDIGO ENCONTRADO');
  console.log(`   ID: ${codeRecord.id}`);
  console.log(`   User ID: ${codeRecord.user_id}`);
  console.log(`   User Name: ${codeRecord.user_name}`);
  console.log(`   Access Token: ${codeRecord.access_token ? '✅ EXISTE' : '❌ NO EXISTE'}`);
  console.log(`   Expira: ${codeRecord.expires_at}`);

  // Marcar como usado (de manera atómica)
  console.log('✅ Marcando código como usado...');
  const updateStmt = db.prepare('UPDATE local_sso_codes SET used_at = ? WHERE id = ?');
  updateStmt.run(now, codeRecord.id);
  
  let userId = codeRecord.user_id;
  let userName = codeRecord.user_name || 'Usuario';
  
  // ✅ USAR EL TOKEN REAL DE LARAVEL PARA OBTENER DATOS DEL USUARIO
  if (codeRecord.access_token) {
    console.log('\n🔍 CONSULTANDO A LARAVEL PARA OBTENER DATOS DEL USUARIO...');
    try {
      console.log(`   Consultando: ${API_BASE_URL}/user`);
      
      
      const userResponse = await fetchNoSSL(`${API_BASE_URL}/user`, {
        headers: {
          'Accept': 'application/json',
          'Authorization': `Bearer ${codeRecord.access_token}`
        }
      });

      console.log(`📡 Respuesta Laravel: ${userResponse.status} ${userResponse.statusText}`);

      if (userResponse.ok) {
        const laravelUser = await userResponse.json();
        console.log('✅ USUARIO OBTENIDO DE LARAVEL');
        console.log(`   ID: ${laravelUser.id}`);
        console.log(`   Email: ${maskEmail(laravelUser.email)}`);
        
        userId = laravelUser.id.toString();
        userName = laravelUser.name;
        
        // ✅ CREAR USUARIO EN NUESTRA BASE DE DATOS
        console.log('\n✅ CREANDO/ACTUALIZANDO USUARIO EN TABLA USERS...');
        ensureUserInDB({
          id: userId,
          name: userName
        });

        console.log('✅ USUARIO CREADO/ACTUALIZADO EXITOSAMENTE');

        // ✅ SINCRONIZAR PLANES
        console.log('\n🔄 SINCRONIZANDO PLANES DEL USUARIO...');
        await syncUserPlansFromBilling(userId, codeRecord.access_token);
        console.log('✅ PLANES SINCRONIZADOS');
      } else {
        const errorText = await userResponse.text();
        console.log(`❌ LARAVEL DEVOLVIO ERROR: ${errorText}`);
      }
    } catch (error) {
      console.log(`❌ ERROR CONSULTANDO LARAVEL: ${error.message}`);
      console.log(error.stack);
    }
  } else {
    console.log('⚠️ NO HAY ACCESS_TOKEN, USANDO FALLBACK LOCAL');
  }
  console.log(`⚠️ Usando fallback local para usuario ${codeRecord.user_id}`);
  
  const newToken = generateInternalToken(codeRecord.user_id);
  
  res.cookie('auth_token', newToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
  });
  
  res.json({
    token: newToken,
    user: {
      id: codeRecord.user_id,
      name: codeRecord.user_name || 'Usuario',
      role_name: 'user'
    }
  });
}

// Guardado automático de borrador: si la invitación aún no se ha guardado
// (status = draft), su archivo es el borrador; si ya está guardada o destacada,
// el borrador va aparte para no tocar su enlace público ni su versión guardada.
// Se acepta PUT (autoguardado normal) y POST (sendBeacon al cerrar la pestaña).
const guardarBorradorHandler = (req, res) => {
  const { userId, filename } = req.params;
  if (!isSafeId(userId) || !isSafeFilename(filename)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }
  if (req.user.id.toString() !== userId) {
    return res.status(403).json({ error: 'No autorizado para modificar esta invitación' });
  }
  const { htmlContent, eventType, eventDomain, eventDate, eventTime } = req.body || {};
  if (!htmlContent || typeof htmlContent !== 'string') {
    return res.status(400).json({ error: 'htmlContent es requerido' });
  }
  const fila = db.prepare('SELECT * FROM invitations WHERE user_id = ? AND filename = ?').get(userId, filename);
  if (!fila) {
    return res.status(404).json({ error: 'Invitación no encontrada' });
  }
  const userFolder = ensureUserFolder(userId);
  const filePath = join(userFolder, filename);
  const esBorradorNuevo = fila.status === 'draft' && fila.is_active !== 1;

  try {
    if (esBorradorNuevo) {
      if (!existsSync(filePath)) return res.status(404).json({ error: 'Archivo no encontrado' });
      escribirAtomico(filePath, htmlContent);
    } else {
      if (!existsSync(filePath)) return res.status(404).json({ error: 'Archivo no encontrado' });
      escribirAtomico(rutaBorrador(userId, filename), htmlContent);
    }
  } catch (error) {
    console.error('No se pudo guardar el borrador:', error.message);
    return res.status(500).json({ error: 'No se pudo guardar el borrador' });
  }

  if (eventType || eventDomain || eventDate || eventTime) {
    db.prepare(`
      UPDATE invitations
      SET event_type = COALESCE(?, event_type),
          event_domain = COALESCE(?, event_domain),
          event_date = COALESCE(?, event_date),
          event_time = COALESCE(?, event_time)
      WHERE user_id = ? AND filename = ?
    `).run(eventType ?? null, eventDomain ?? null, eventDate ?? null, eventTime ?? null, userId, filename);
  }

  res.json({
    success: true,
    status: esBorradorNuevo ? 'draft' : 'saved',
    has_draft: esBorradorNuevo ? 0 : 1,
    saved_at: new Date().toISOString()
  });
};
app.put('/api/invitations/:userId/:filename/draft', authMiddleware, guardarBorradorHandler);
app.post('/api/invitations/:userId/:filename/draft', authMiddleware, guardarBorradorHandler);

// DELETE /api/invitations/:userId/:filename/draft - Descarta únicamente los
// cambios sin guardar de una invitación ya guardada/destacada. No toca su
// archivo guardado ni el enlace público. Un borrador completo (status='draft')
// se elimina con DELETE /api/invitations/:invitationId.
app.delete('/api/invitations/:userId/:filename/draft', authMiddleware, (req, res) => {
  const { userId, filename } = req.params;
  if (!isSafeId(userId) || !isSafeFilename(filename)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }
  if (req.user.id.toString() !== userId) {
    return res.status(403).json({ error: 'No autorizado para modificar esta invitación' });
  }
  const fila = db.prepare('SELECT * FROM invitations WHERE user_id = ? AND filename = ?').get(userId, filename);
  if (!fila) {
    return res.status(404).json({ error: 'Invitación no encontrada' });
  }
  if (fila.status === 'draft') {
    return res.status(400).json({ error: 'Esta invitación es un borrador completo; elimínala desde su tarjeta.' });
  }
  try {
    const borrador = rutaBorrador(userId, filename);
    if (existsSync(borrador)) unlinkSync(borrador);
  } catch (error) {
    return res.status(500).json({ error: 'No se pudo descartar el borrador' });
  }
  res.json({ success: true, has_draft: 0 });
});

// PUT /api/invitations/:userId/:filename - Guarda de verdad una invitación
// (deja de ser borrador). Con publish=true además la vuelve la destacada del
// plan y reemplaza el enlace público anterior.
app.put('/api/invitations/:userId/:filename', authMiddleware, (req, res) => {
  const { userId, filename } = req.params;
  if (!isSafeId(userId) || !isSafeFilename(filename)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }
  const { eventType, eventDomain, eventDate, eventTime, htmlContent, publish } = req.body;
  
  if (req.user.id.toString() !== userId) {
    return res.status(403).json({ error: 'No autorizado para modificar esta invitación' });
  }
  
  const filePath = join(storagePath, userId, filename);
  if (!existsSync(filePath)) {
    // "Personalizar esta invitación" (catálogo) abre una plantilla que todavía
    // no es del usuario: no hay nada que actualizar. Se responde con un código
    // para que el editor la guarde como nueva (POST /api/invitations), que sí
    // exige plan.
    const esPlantilla = existsSync(join(historicoPath, filename))
      && db.prepare('SELECT 1 FROM catalogo WHERE filename = ?').get(filename);
    if (esPlantilla) {
      return res.status(409).json({ error: 'Esta invitación todavía no es tuya: se guarda como nueva.', code: 'PLANTILLA_CATALOGO' });
    }
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }
  
  if (htmlContent) {
    escribirAtomico(filePath, htmlContent);
    // Bug de 'guardo en el editor y el link público no refleja el cambio':
    // el catálogo sirve una COPIA en storage/historico con el mismo filename;
    // si esta invitación está publicada, mantener la copia sincronizada.
    try {
      const historicoCopy = join(DATA_DIR, 'storage', 'historico', filename);
      if (existsSync(historicoCopy)) {
        writeFileSync(historicoCopy, htmlContent, 'utf-8');
        console.log(`🔄 Copia pública (historico) sincronizada: ${filename}`);
      }
    } catch (syncError) {
      console.warn('No se pudo sincronizar la copia histórica:', syncError.message);
    }
  }

  // Al guardar de verdad, el borrador pendiente queda incorporado y se retira:
  // el panel ya no debe seguir mostrando una copia como borrador.
  try {
    const borrador = rutaBorrador(userId, filename);
    if (existsSync(borrador)) unlinkSync(borrador);
  } catch (error) {
    console.warn('No se pudo retirar el borrador pendiente:', error.message);
  }
  
  const updateStmt = db.prepare(`
    UPDATE invitations 
    SET event_type = COALESCE(?, event_type),
        event_domain = COALESCE(?, event_domain),
        event_date = COALESCE(?, event_date),
        event_time = COALESCE(?, event_time),
        status = 'saved'
    WHERE user_id = ? AND filename = ?
  `);
  updateStmt.run(eventType, eventDomain, eventDate, eventTime, userId, filename);

  const fila = db.prepare('SELECT * FROM invitations WHERE user_id = ? AND filename = ?').get(userId, filename);
  let isActive = fila?.is_active ? 1 : 0;
  if (publish === true && fila) {
    if (!fila.purchase_id) {
      return res.status(400).json({ error: 'La invitación no tiene un plan asociado' });
    }
    activateInvitation(userId, fila.purchase_id, fila.id);
    isActive = 1;
  }
  
  res.json({
    success: true,
    id: fila?.id ?? null,
    status: 'saved',
    is_active: isActive,
    slug: fila?.slug || null,
    publicUrl: fila?.slug ? enlacePublico(fila.slug) : null
  });
});

// POST /api/invitations - Crea una nueva invitación vinculada a un plan
app.post('/api/invitations', authMiddleware, (req, res) => {
  // honoreeNames: nombres de quienes se festejan ("Ana García", "Luis Pérez");
  // con ellos el enlace público dice "boda-de-ana-y-luis-7k2q".
  // draft: se crea como borrador (no público). activate: false guarda como
  // guardada sin destacarla. Sin esas banderas se conserva el comportamiento
  // anterior (crear y destacar) para los clientes que ya usan la API.
  const { htmlContent, eventType, purchaseId, honoreeNames, draft, activate } = req.body;
  const userId = req.user.id.toString();
  const esBorrador = draft === true || draft === 1 || draft === 'true';
  const activar = !esBorrador && activate !== false;

  if (!htmlContent) {
    return res.status(400).json({ error: 'htmlContent es requerido' });
  }

  if (!purchaseId) {
    return res.status(400).json({ error: 'purchaseId es requerido' });
  }

  const plan = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(userId, purchaseId);
  if (!plan) {
    return res.status(404).json({ error: 'Plan no encontrado para este usuario' });
  }

  const userFolder = ensureUserFolder(userId);
  const timestamp = Date.now();
  const filename = `invitation_${timestamp}.html`;
  const festejados = (Array.isArray(honoreeNames) ? honoreeNames : [honoreeNames])
    .filter((n) => typeof n === 'string' && n.trim())
    .slice(0, 2);

  const filePath = join(userFolder, filename);
  writeFileSync(filePath, htmlContent, 'utf-8');

  // El enlace termina en un sufijo al azar. Si saliera repetido (no puede haber
  // dos invitaciones con el mismo), se prueba con otro.
  const insertar = db.prepare(
    'INSERT INTO invitations (user_id, filename, slug, event_type, purchase_id, plan_slug, status, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 0)'
  );
  let slug;
  for (let intento = 0; ; intento++) {
    slug = generateSlug(eventType || 'invitacion', timestamp, festejados);
    try {
      insertar.run(userId, filename, slug, eventType || 'Invitacion', purchaseId, plan.plan_slug, esBorrador ? 'draft' : 'saved');
      break;
    } catch (e) {
      if (intento >= 4 || !/UNIQUE/.test(String(e?.message || e))) throw e;
    }
  }

  const newInv = db.prepare('SELECT id FROM invitations WHERE user_id = ? AND filename = ?').get(userId, filename);
  if (newInv && activar) {
    activateInvitation(userId, purchaseId, newInv.id);
  }

  syncUserInvitationsCount(userId);

  const publicUrl = `${enlacePublico(slug)}`;
  const updatedPlan = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(userId, purchaseId);

  res.json({
    success: true,
    filename,
    slug,
    publicUrl,
    purchase_id: purchaseId,
    plan_slug: plan.plan_slug,
    status: esBorrador ? 'draft' : 'saved',
    is_active: activar ? 1 : 0,
    generation_available: Math.max(0, updatedPlan.generation_credits - updatedPlan.generation_used),
    invites_available: Math.max(0, updatedPlan.invites_included - updatedPlan.invites_used)
  });
});

// GET /api/invitations-link/:filename - Enlace público de una invitación propia,
// para compartirlo desde el editor. Solo si está a la vista (activada) se puede
// abrir; si otra del mismo plan es la destacada, se avisa.
app.get('/api/invitations-link/:filename', authMiddleware, (req, res) => {
  const inv = db.prepare('SELECT slug, is_active, status FROM invitations WHERE user_id = ? AND filename = ?')
    .get(req.user.id.toString(), req.params.filename);
  if (!inv) {
    return res.status(404).json({ error: 'Invitación no encontrada' });
  }
  res.json({
    slug: inv.slug,
    publicUrl: enlacePublico(inv.slug),
    isActive: !!inv.is_active,
    status: inv.status === 'draft' ? 'draft' : 'saved',
    hasDraft: !!infoBorrador(req.user.id.toString(), req.params.filename)
  });
});

app.patch('/api/invitations/:invitationId/activate', authMiddleware, (req, res) => {
  const { invitationId } = req.params;
  const inv = db.prepare('SELECT * FROM invitations WHERE id = ?').get(invitationId);
  if (!inv) {
    return res.status(404).json({ error: 'Invitación no encontrada' });
  }
  if (req.user.id.toString() !== inv.user_id) {
    return res.status(403).json({ error: 'No autorizado' });
  }
  if (!inv.purchase_id) {
    return res.status(400).json({ error: 'La invitación no tiene un plan asociado' });
  }
  // Si la tarjeta destacada viene de un borrador de cambios sin guardar, se
  // incorpora primero ese borrador al archivo guardado antes de publicarlo.
  if (req.body?.commitDraft === true) {
    const borrador = rutaBorrador(inv.user_id, inv.filename);
    const filePath = join(storagePath, inv.user_id.toString(), inv.filename);
    if (existsSync(borrador)) {
      try {
        writeFileSync(filePath, readFileSync(borrador, 'utf-8'), 'utf-8');
        unlinkSync(borrador);
      } catch (error) {
        return res.status(500).json({ error: 'No se pudo guardar el borrador antes de destacar' });
      }
    }
  }
  activateInvitation(inv.user_id, inv.purchase_id, inv.id);
  res.json({
    success: true,
    active_invitation: { id: inv.id, filename: inv.filename, slug: inv.slug },
    publicUrl: enlacePublico(inv.slug)
  });
});

app.delete('/api/invitations/:invitationId', authMiddleware, (req, res) => {
  const { invitationId } = req.params;
  const inv = db.prepare('SELECT * FROM invitations WHERE id = ?').get(invitationId);
  if (!inv) {
    return res.status(404).json({ error: 'Invitación no encontrada' });
  }
  if (req.user.id.toString() !== inv.user_id) {
    return res.status(403).json({ error: 'No autorizado' });
  }
  if (inv.purchase_id) {
    const planCount = db.prepare('SELECT COUNT(*) as count FROM invitations WHERE user_id = ? AND purchase_id = ?').get(inv.user_id, inv.purchase_id)?.count || 0;
    if (planCount <= 1) {
      return res.status(400).json({ error: 'No puedes eliminar la única invitación de este plan' });
    }
  }
  const filePath = join(storagePath, inv.user_id.toString(), inv.filename);
  if (existsSync(filePath)) {
    try { unlinkSync(filePath); } catch (e) { console.warn('No se pudo borrar el archivo:', e.message); }
  }
  try {
    const borrador = rutaBorrador(inv.user_id, inv.filename);
    if (existsSync(borrador)) unlinkSync(borrador);
  } catch (e) { console.warn('No se pudo borrar el borrador:', e.message); }
  db.prepare('DELETE FROM invitations WHERE id = ?').run(inv.id);
  if (inv.purchase_id && inv.is_active === 1) {
    // Solo una invitación guardada puede pasar a destacada; un borrador nunca
    // se publica solo al borrar la anterior.
    const remaining = db.prepare(
      "SELECT id FROM invitations WHERE user_id = ? AND purchase_id = ? AND COALESCE(status, 'saved') = 'saved' ORDER BY created_at DESC LIMIT 1"
    ).get(inv.user_id, inv.purchase_id);
    if (remaining) {
      activateInvitation(inv.user_id, inv.purchase_id, remaining.id);
    }
  }
  syncUserInvitationsCount(inv.user_id);
  res.json({ success: true });
});

app.post('/api/user/:id/consume-credit', authMiddleware, (req, res) => {
  const { id } = req.params;
  const { purchaseId } = req.body;

  if (req.user.id.toString() !== id) {
    return res.status(403).json({ error: 'No autorizado' });
  }

  if (!purchaseId) {
    return res.status(400).json({ error: 'purchaseId es requerido' });
  }

  const plan = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(id, purchaseId);
  if (!plan) {
    return res.status(404).json({ error: 'Plan no encontrado' });
  }

  const iterationAvailable = Math.max(0, plan.iteration_credits - plan.iteration_used);
  if (iterationAvailable < 1) {
    return res.status(400).json({ error: 'No tienes créditos de iteración disponibles en este plan' });
  }

  db.prepare('UPDATE user_plans SET iteration_used = iteration_used + 1 WHERE user_id = ? AND purchase_id = ?').run(id, purchaseId);

  const updated = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(id, purchaseId);
  res.json({
    success: true,
    iteration_credits: Math.max(0, updated.iteration_credits - updated.iteration_used),
    purchase_id: purchaseId
  });
});

app.post('/api/user/:id/consume-generation-credit', authMiddleware, (req, res) => {
  const { id } = req.params;
  const { purchaseId } = req.body;

  if (req.user.id.toString() !== id) {
    return res.status(403).json({ error: 'No autorizado' });
  }

  if (!purchaseId) {
    return res.status(400).json({ error: 'purchaseId es requerido' });
  }

  const plan = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(id, purchaseId);
  if (!plan) {
    return res.status(404).json({ error: 'Plan no encontrado' });
  }

  const generationAvailable = Math.max(0, plan.generation_credits - plan.generation_used);
  if (generationAvailable < 1) {
    return res.status(400).json({ error: 'No tienes créditos de generación disponibles en este plan' });
  }

  db.prepare('UPDATE user_plans SET generation_used = generation_used + 1 WHERE user_id = ? AND purchase_id = ?').run(id, purchaseId);

  const updated = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(id, purchaseId);
  res.json({
    success: true,
    generation_credits: Math.max(0, updated.generation_credits - updated.generation_used),
    purchase_id: purchaseId
  });
});

// GET /api/invitations/:userId - Lista archivos del usuario (protegido)
app.get('/api/invitations/:userId', authMiddleware, (req, res) => {
  const { userId } = req.params;
  if (!isSafeId(userId)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }
  
  if (req.user.id.toString() !== userId) {
    return res.status(403).json({ error: 'No autorizado para ver estas invitaciones' });
  }
  
  const invitations = getUserInvitations(userId);
  
  res.json({ invitations });
});

// GET /api/invitations/:userId/:filename - Devuelve contenido del archivo (protegido)
// Si el archivo no está en la carpeta del usuario, busca en el HISTÓRICO del
// catálogo (plantillas destacadas): así el editor puede cargar una plantilla
// del catálogo desde "Personalizar esta invitación".
app.get('/api/invitations/:userId/:filename', authMiddleware, async (req, res) => {
  const { userId, filename } = req.params;
  if (!isSafeId(userId) || !isSafeFilename(filename)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }

  if (req.user.id.toString() !== userId) {
    return res.status(403).json({ error: 'No autorizado para ver esta invitación' });
  }

  const filePath = join(storagePath, userId, filename);

  if (!existsSync(filePath)) {
    // Fallback: plantilla del catálogo (histórico). Solo si existe en la
    // tabla catalogo — el usuario está autenticado y el editor la abrirá
    // como base para personalizar.
    const historicoFile = join(historicoPath, filename);
    if (existsSync(historicoFile)) {
      const filaCatalogo = db.prepare('SELECT * FROM catalogo WHERE filename = ?').get(filename);
      if (filaCatalogo) {
        let content = '';
        try {
          const quiereEn = String(req.query.lang || '').toLowerCase() === 'en';
          if (quiereEn) {
            const demo = await obtenerDemoParaLang(filename, 'en', { db });
            content = demo?.html || '';
          } else {
            const demo = leerDemoEsLimpia(filename, { event: eventoDeItem(filaCatalogo) });
            content = demo?.html || '';
          }
        } catch (e) {
          console.warn('[DEMO-EN] No se pudo preparar la plantilla del catálogo:', e.message);
        }
        if (!content) content = readFileSync(historicoFile, 'utf-8');
        res.setHeader('Content-Type', 'text/html');
        res.setHeader('X-Invitation-Status', 'draft');
        res.setHeader('X-Invitation-Active', '0');
        res.setHeader('X-Invitation-Draft', '0');
        res.setHeader('X-Invitation-Template', '1');
        return res.send(content);
      }
    }
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }

  const fila = db.prepare('SELECT * FROM invitations WHERE user_id = ? AND filename = ?').get(userId, filename);
  const borrador = rutaBorrador(userId, filename);
  const hayBorrador = existsSync(borrador);
  const rutaALeer = hayBorrador ? borrador : filePath;
  let content;
  let actualizado = '';
  try {
    content = readFileSync(rutaALeer, 'utf-8');
    actualizado = statSync(rutaALeer).mtime.toISOString();
  } catch (e) {
    return res.status(500).json({ error: 'No se pudo leer la invitación' });
  }

  res.setHeader('Content-Type', 'text/html');
  res.setHeader('X-Invitation-Status', fila?.status === 'draft' ? 'draft' : 'saved');
  res.setHeader('X-Invitation-Active', fila?.is_active ? '1' : '0');
  res.setHeader('X-Invitation-Draft', hayBorrador ? '1' : '0');
  res.setHeader('X-Invitation-Updated-At', actualizado);
  res.send(content);
});

// GET /api/preview/:userId/:filename - Preview interno del dashboard (sin importar is_active).
// Sirve el HTML de cualquier invitación del usuario. Para preview del panel únicamente;
// el acceso público para compartir sigue siendo /i/:slug (que valida is_active=1).
app.get('/api/preview/:userId/:filename', authMiddleware, (req, res) => {
  const { userId, filename } = req.params;
  if (!isSafeId(userId) || !isSafeFilename(filename)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }
  if (req.user.id.toString() !== userId) {
    return res.status(403).json({ error: 'No autorizado' });
  }
  // Evitar path traversal: el filename debe ser un basename simple
  if (filename.includes('/') || filename.includes('..') || filename.includes('\\')) {
    return res.status(400).json({ error: 'Filename inválido' });
  }
  const filePath = join(storagePath, userId, filename);
  if (!existsSync(filePath)) {
    return res.status(404).send('Invitación no encontrada');
  }
  // El panel puede pedir la vista previa del borrador pendiente (?draft=1).
  const borrador = rutaBorrador(userId, filename);
  const rutaALeer = req.query.draft === '1' && existsSync(borrador) ? borrador : filePath;
  const content = readFileSync(rutaALeer, 'utf-8');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.send(content);
});


// GET /api/get-user/:userId - Datos completos del usuario con créditos e invitaciones (protegido)
app.get('/api/get-user/:userId', authMiddleware, (req, res) => {
  const { userId } = req.params;
  if (!isSafeId(userId)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }

  if (req.user.id.toString() !== userId) {
    return res.status(403).json({ error: 'No autorizado' });
  }

  const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);
  if (!user) {
    return res.status(404).json({ error: 'Usuario no encontrado' });
  }

  syncUserInvitationsCount(userId);

  // El plan más reciente (compra con número mayor) va primero: es el que el
  // panel y el editor toman por defecto.
  const rawPlans = db.prepare('SELECT * FROM user_plans WHERE user_id = ? ORDER BY CAST(purchase_id AS INTEGER) DESC, id DESC').all(userId);
  const plans = rawPlans.map(p => getPlanWithInvitation(p, userId));

  const invitations = getUserInvitations(userId);

  res.json({
    user_id: user.user_id,
    name: user.name,
    created_at: user.created_at,
    plans,
    invitations
  });
});

function extractMetadataFromHTML(htmlContent) {
  let title = '';
  let eventType = '';
  let theme = '';
  let colors = [];
  let tags = [];
  let primaryColor = '';
  let secondaryColor = '';

  // El comentario lo escriben los agentes DESPUÉS de </html> y puede venir
  // en una línea o multilínea (plantilla de agents-prompt.js), con o sin
  // espacios alrededor. Este patrón cubre todas las variantes.
  const invitationDataMatch = htmlContent.match(/<!--\s*INVITATION_DATA:\s*(\{[\s\S]*?\})\s*-->/);
  if (invitationDataMatch) {
    try {
      const metadata = JSON.parse(invitationDataMatch[1]);
      title = metadata.title || '';
      eventType = metadata.eventType || '';
      theme = metadata.theme || '';
      colors = metadata.colors || [];
      tags = metadata.tags || [];
    } catch (e) {
      console.error('Error parsing INVITATION_DATA:', e);
    }
  }

  const editorMetaMatch = htmlContent.match(/<script type="application\/json" id="invitation-editor-metadata">([\s\S]*?)<\/script>/);
  if (editorMetaMatch) {
    try {
      const editorMeta = JSON.parse(editorMetaMatch[1]);
      if (!title && editorMeta.title) title = editorMeta.title;
      if (!eventType && editorMeta.eventType) eventType = editorMeta.eventType;
      if (!theme && editorMeta.theme) theme = editorMeta.theme;
      if (editorMeta.primaryColor) primaryColor = editorMeta.primaryColor;
      if (editorMeta.secondaryColor) secondaryColor = editorMeta.secondaryColor;
    } catch (e) {
      console.error('Error parsing invitation-editor-metadata:', e);
    }
  }

  if (!title) {
    const titleMatch = htmlContent.match(/<title[^>]*>(.*?)<\/title>/i);
    if (titleMatch && titleMatch[1].trim()) {
      title = titleMatch[1].trim();
    }
  }

  return { title, eventType, theme, colors, tags, primaryColor, secondaryColor };
}

// Texto seguro de un nodo: los selectores por PREFIJO (data-gemini-id^=)
// pueden caer en contenedores cuyo textContent arrastra <style> completos y
// MB de HTML. Aquí se baja al primer descendiente con texto corto y limpio
// (un dato real de usuario nunca pasa de ~300 caracteres ni contiene CSS).
function safeText(el, max = 300) {
  if (!el) return '';
  const candidatos = [el, ...el.querySelectorAll('h1,h2,h3,h4,h5,h6,span,p,b,strong,em,i,a,div')];
  for (const n of candidatos) {
    if (/^(STYLE|SCRIPT)$/i.test(n.nodeName || '')) continue;
    const t = (n.textContent || '').replace(/\s+/g, ' ').trim();
    if (t && t.length <= max && !/[{};]/.test(t.slice(0, 80))) return t;
  }
  return '';
}

function extractUserDataFromHTML(htmlContent) {
  const userData = {
    names: '',
    eventDate: '',
    eventTime: '',
    ceremonyLocation: '',
    receptionLocation: '',
    parents: '',
    godparents: '',
    dressCode: '',
    giftRegistry: ''
  };

  if (!htmlContent) return userData;

  try {
    const { document } = parseHTML(htmlContent);

    // Nombres: buscar portada-nombre, portada-novia, portada-novio
    const nameSelectors = [
      '[data-gemini-id^="portada-nombre"]',
      '[data-gemini-id^="portada-novia"]',
      '[data-gemini-id^="portada-novio"]'
    ];
    for (const sel of nameSelectors) {
      const el = document.querySelector(sel);
      const t = safeText(el);
      if (t) {
        userData.names = t;
        break;
      }
    }

    // Fecha y hora: buscar data-countdown-target
    const countdownEl = document.querySelector('[data-countdown-target]');
    if (countdownEl) {
      const target = countdownEl.getAttribute('data-countdown-target');
      if (target) {
        const d = new Date(target);
        if (!isNaN(d.getTime())) {
          userData.eventDate = d.toISOString().split('T')[0];
          userData.eventTime = d.toTimeString().substring(0, 5);
        }
      }
    }

    // Fecha/hora alternativas: <time datetime="">
    if (!userData.eventDate) {
      const timeEl = document.querySelector('time[datetime]');
      if (timeEl) {
        const dt = timeEl.getAttribute('datetime');
        if (dt) {
          // Si el datetime es solo fecha (YYYY-MM-DD) o include tz, evitamos
          // el salto de dia por conversion UTC usando la parte literal antes
          // del separador. Si hay hora T, parseamos normal.
          const dateOnly = dt.length === 10 ? dt : '';
          if (dateOnly) {
            userData.eventDate = dateOnly;
          } else {
            const d = new Date(dt);
            if (!isNaN(d.getTime())) {
              userData.eventDate = d.toISOString().split('T')[0];
              userData.eventTime = d.toTimeString().substring(0, 5);
            }
          }
        }
      }
    }

    // Ubicacion: ubicacion-ceremonia, ubicacion-recepcion
    const ceremonyEl = document.querySelector('[data-gemini-id^="ubicacion-ceremonia"]');
    userData.ceremonyLocation = safeText(ceremonyEl);
    const receptionEl = document.querySelector('[data-gemini-id^="ubicacion-recepcion"]');
    userData.receptionLocation = safeText(receptionEl);

    // Padres: padres-padre, padres-novia, padres-novio
    const padreEl = document.querySelector('[data-gemini-id^="padres-padre"], [data-gemini-id^="padres-novia"], [data-gemini-id^="padres-novio"]');
    userData.parents = safeText(padreEl);

    // Padrinos: padrinos-*
    const padrinoEl = document.querySelector('[data-gemini-id^="padrinos"]');
    userData.godparents = safeText(padrinoEl);

    // Vestimenta: detalles-vestimenta
    const vestimentaEl = document.querySelector('[data-gemini-id^="detalles-vestimenta"]');
    userData.dressCode = safeText(vestimentaEl);

    // Regalo: detalles-regalo
    const regaloEl = document.querySelector('[data-gemini-id^="detalles-regalo"]');
    userData.giftRegistry = safeText(regaloEl);
  } catch (e) {
    console.error('Error extrayendo userData del HTML:', e);
  }

  return userData;
}

function colorNameFromHex(hex) {
  if (!hex) return '';
  const h = hex.toLowerCase();
  const map = {
    '#ff0000': 'Rojo', '#e74c3c': 'Rojo', '#c0392b': 'Rojo oscuro',
    '#f44336': 'Rojo', '#ff5252': 'Rojo claro',
    '#ff9800': 'Naranja', '#f57c00': 'Naranja oscuro', '#ff6d00': 'Naranja intenso',
    '#ffc107': 'Ámbar', '#ffb300': 'Ámbar dorado',
    '#ffeb3b': 'Amarillo', '#fdd835': 'Amarillo', '#f9a825': 'Amarillo oscuro',
    '#4caf50': 'Verde', '#66bb6a': 'Verde claro', '#2e7d32': 'Verde oscuro',
    '#8bc34a': 'Verde lima', '#7cb342': 'Verde oliva',
    '#009688': 'Teal', '#00bcd4': 'Cian', '#00acc1': 'Cian oscuro',
    '#00bcd4': 'Cian',
    '#2196f3': 'Azul', '#1976d2': 'Azul oscuro', '#0d47a1': 'Azul marino',
    '#71aaf4': 'Azul cielo', '#64b5f6': 'Azul cielo', '#90caf9': 'Azul claro',
    '#42a5f5': 'Azul', '#1e88e5': 'Azul',
    '#3f51b5': 'Índigo', '#5c6bc0': 'Índigo claro',
    '#9c27b0': 'Púrpura', '#8e24aa': 'Púrpura', '#7b1fa2': 'Púrpura oscuro',
    '#673ab7': 'Violeta oscuro', '#7e57c2': 'Lavanda',
    '#e91e63': 'Rosa', '#f06292': 'Rosa claro', '#ec407a': 'Rosa',
    '#f472b6': 'Rosa', '#fb7185': 'Rosa coral',
    '#9f1239': 'Rosa oscuro', '#be185d': 'Rosa intenso',
    '#ffffff': 'Blanco', '#fafafa': 'Blanco humo',
    '#000000': 'Negro', '#121212': 'Negro', '#212121': 'Negro',
    '#1a1a2e': 'Negro azulado',
    '#607d8b': 'Gris azulado', '#78909c': 'Gris azulado claro',
    '#9e9e9e': 'Gris', '#bdbdbd': 'Gris claro', '#757575': 'Gris oscuro',
    '#795548': 'Marrón', '#8d6e63': 'Marrón claro', '#5d4037': 'Marrón oscuro',
    '#ffd700': 'Dorado', '#daa520': 'Dorado oscuro', '#f0c040': 'Dorado claro',
    '#c0c0c0': 'Plateado', '#e0e0e0': 'Plateado claro',
    '#a31545': 'Burgundy', '#800020': 'Burgundy',
  };
  if (map[h]) return map[h];

  const r = parseInt(h.slice(1, 3), 16);
  const g = parseInt(h.slice(3, 5), 16);
  const b = parseInt(h.slice(5, 7), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return h;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2 / 255;
  const d = max - min;
  if (d === 0) return l < 0.15 ? 'Negro' : l > 0.85 ? 'Blanco' : 'Gris';
  const s = l > 0.5 ? d / (510 - max - min) : d / (max + min);
  let h2;
  if (max === r) h2 = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h2 = ((b - r) / d + 2) * 60;
  else h2 = ((r - g) / d + 4) * 60;

  let name = '';
  if (s < 0.1) name = l < 0.15 ? 'Negro' : l > 0.85 ? 'Blanco' : 'Gris';
  else if (h2 < 15) name = 'Rojo';
  else if (h2 < 45) name = 'Naranja';
  else if (h2 < 65) name = 'Amarillo';
  else if (h2 < 80) name = 'Lima';
  else if (h2 < 160) name = 'Verde';
  else if (h2 < 200) name = 'Teal';
  else if (h2 < 260) name = 'Azul';
  else if (h2 < 290) name = 'Índigo';
  else if (h2 < 330) name = 'Púrpura';
  else name = 'Rojo';

  if (s < 0.3) name = l < 0.4 ? name + ' oscuro' : l > 0.7 ? name + ' claro' : name;
  return name;
}

let _lastHistoricoSync = 0;
// Lee CABEZA + COLA del HTML sin cargar el archivo completo: los metadatos
// (invitation-editor-metadata, <title>) viven en el <head> y el comentario
// INVITATION_DATA se escribe DESPUÉS de </html> (agents-prompt.js lo pide al
// final). El medio del archivo son MB de imágenes base64 que no aportan nada.
// Leer cada huérfano completo bloqueaba el event loop durante minutos.
function readHtmlHeadTail(filePath, maxBytes = 512 * 1024) {
  const fd = openSync(filePath, 'r');
  try {
    const { size } = statSync(filePath);
    const len = Math.min(size, maxBytes);
    const buf = Buffer.alloc(len);
    const { bytesRead: headRead } = readSync(fd, buf, 0, len, 0);
    let out = buf.toString('utf-8', 0, headRead);
    if (size > maxBytes) {
      const tailLen = Math.min(size, maxBytes);
      const tailBuf = Buffer.alloc(tailLen);
      const { bytesRead: tailRead } = readSync(fd, tailBuf, 0, tailLen, size - tailLen);
      out += '\n' + tailBuf.toString('utf-8', 0, tailRead);
    }
    return out;
  } finally {
    closeSync(fd);
  }
}

function syncHistoricoWithDB(force = false) {
  // Throttle: el listado del admin llama esta función en cada carga; con
  // cientos de archivos de varios MB el readdirSync + comparación se nota.
  // Sincronizar como máximo una vez cada 30s por proceso es suficiente (los
  // archivos nuevos llegan con su fila insertada por /api/generate-html).
  if (!force && Date.now() - _lastHistoricoSync < 30000) return;
  _lastHistoricoSync = Date.now();
  if (!existsSync(historicoPath)) return;
  const files = readdirSync(historicoPath).filter(f => f.endsWith('.html'));
  const existingRows = db.prepare('SELECT filename FROM catalogo').all();
  const existingFiles = new Set(existingRows.map(r => r.filename));

  const insertStmt = db.prepare(`
    INSERT INTO catalogo (filename, title, event_type, theme, colors, tags, primary_color, secondary_color, event_date, event_time, user_data, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);

  for (const file of files) {
    if (existingFiles.has(file)) continue;
    try {
      const filePath = join(historicoPath, file);
      const muestra = readHtmlHeadTail(filePath);
      const meta = extractMetadataFromHTML(muestra);
      const ud = extractUserDataFromHTML(muestra);
      insertStmt.run(
        file,
        meta.title || file.replace('.html', ''),
        meta.eventType || '',
        meta.theme || '',
        JSON.stringify(meta.colors),
        JSON.stringify(meta.tags),
        meta.primaryColor || '',
        meta.secondaryColor || '',
        ud.eventDate || '',
        ud.eventTime || '',
        JSON.stringify(ud)
      );
      console.log('📊 Sincronizado archivo huérfano en catalogo:', file);
    } catch (e) {
      console.error('Error sincronizando archivo', file, ':', e);
    }
  }
}

/** Entrega una invitación pública por su enlace corto (misma política para
 *  "/boda-de-ana-y-luis-7k2q" y para los enlaces anteriores "/i/boda-7k2q"). */
const servirInvitacionPublica = (slug, res, { embed = false } = {}) => {
  const inv = db.prepare('SELECT user_id, filename FROM invitations WHERE slug = ? AND is_active = 1').get(slug);
  if (!inv) return false;
  const filePath = join(storagePath, inv.user_id.toString(), inv.filename);
  if (!existsSync(filePath)) return false;
  // Invitaciones personales: nunca indexar (nombres, fechas y direcciones de
  // familias) y siempre en sandbox (sus scripts no alcanzan el origen de la app).
  sendInvitationHtml(res, readFileSync(filePath, 'utf-8'), { embed });
  return true;
};

// Enlaces anteriores. Se conservan: las invitaciones ya compartidas tienen que
// seguir abriéndose.
app.get('/i/:slug', (req, res) => {
  try {
    if (!servirInvitacionPublica(req.params.slug, res, { embed: req.query.embed === 'true' })) {
      res.status(404).send('Invitación no encontrada');
    }
  } catch (error) {
    console.error('Error sirviendo invitación pública:', error);
    res.status(500).send('Error interno del servidor');
  }
});

// GET /api/catalogo - Obtener todas las invitaciones del catálogo (público)
// Whether the request carries a valid admin session (non-blocking check).
const isAdminRequest = (req) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return false;
  return !!db.prepare('SELECT admin_id FROM admin_sessions WHERE token = ? AND expires_at > ?').get(token, new Date().toISOString());
};

// Reparación de user_data envenenado: el extractor antiguo (textContent de
// contenedores con <style>) guardó CSS/HTML completos en los campos de datos
// — filas con 4-8MB en user_data hacían que el listado del historial tardara
// MINUTOS (respuesta de decenas de MB). Se conserva solo lo que parece un
// dato real (texto corto sin CSS). Idempotente y barato tras la primera vez.
function repararUserDataCatalogo() {
  try {
    const rows = db.prepare('SELECT id, user_data FROM catalogo WHERE LENGTH(user_data) > 2000').all();
    for (const r of rows) {
      try {
        const ud = JSON.parse(r.user_data || '{}');
        let cambiado = false;
        for (const k of Object.keys(ud)) {
          if (typeof ud[k] === 'string' && ud[k].length > 500) { ud[k] = ''; cambiado = true; }
        }
        if (cambiado) {
          db.prepare('UPDATE catalogo SET user_data = ? WHERE id = ?').run(JSON.stringify(ud), r.id);
          console.log(`🧹 user_data reparado en catalogo id=${r.id}`);
        }
      } catch { /* JSON inválido: se deja tal cual */ }
    }
  } catch (e) {
    console.error('Error reparando user_data:', e);
  }
}
repararUserDataCatalogo();

// Nunca enviar campos de user_data gigantes en el listado (segunda barrera:
// aunque vuelva a colarse basura, la respuesta no puede volver a inflarse).
const sanitizarUserDataLista = (raw) => {
  if (!raw) return null;
  try {
    const ud = JSON.parse(raw);
    const out = {};
    for (const k of Object.keys(ud)) {
      const v = ud[k];
      out[k] = typeof v === 'string' && v.length > 500 ? '' : v;
    }
    return JSON.stringify(out);
  } catch { return null; }
};

app.get('/api/catalogo', async (req, res) => {
  try {
    syncHistoricoWithDB();
    const { rutaEnDe } = await import('./ssr/product-page.js');
    // The full list includes every generation with the families' data; only an
    // admin gets it. The public catalog shows starred designs without user_data.
    const admin = isAdminRequest(req);
    const starred = admin ? req.query.starred : 'true';
    // SOLO columnas ligeras: el listado es una tabla. Las columnas pesadas
    // (seo_content_json ~35KB, structured_data ~20KB, seo_card) las sirven
    // los endpoints de detalle; mandarlas aquí hacía respuestas de varios MB
    // y la pestaña de historial tardaba una eternidad en cargar.
    const cols = 'id, filename, title, event_type, theme, colors, tags, primary_color, secondary_color, event_date, event_time, starred, slug, slug_en, created_at, event_domain'
      + (admin ? ', user_data' : '');
    let query = `SELECT ${cols} FROM catalogo`;
    if (starred === 'true') {
      query += ' WHERE starred = 1';
    }
    query += ' ORDER BY created_at DESC LIMIT 100';
    const stmt = db.prepare(query);
    const invitaciones = stmt.all().map(inv => ({
      ...inv,
      starred: inv.starred === 1,
      primary_color: inv.primary_color || '',
      secondary_color: inv.secondary_color || '',
      event_domain: inv.event_domain || null,
      event_date: inv.event_date || null,
      event_time: inv.event_time || null,
      user_data: admin ? sanitizarUserDataLista(inv.user_data) : null,
      slug: inv.slug || null,
      // La dirección en inglés de la misma página (su carpeta va en inglés).
      slug_en: inv.slug ? rutaEnDe(inv, `/catalogo/${inv.slug}`) : null
    }));
    res.json({ invitaciones });
  } catch (error) {
    console.error('Error obteniendo catálogo:', error);
    res.status(500).json({ error: 'Error al obtener catálogo' });
  }
});

// Historico holds every customer generation (names, addresses, minors). Only
// starred showcase items are public; anything else needs an admin session.
const canViewHistorico = (req, filename) =>
  isAdminRequest(req) || !!db.prepare('SELECT 1 FROM catalogo WHERE filename = ? AND starred = 1').get(filename);

// GET /api/catalogo/:filename - Obtener una invitación del catálogo (público solo si está destacada)
// ?lang=en devuelve la demo en inglés (se genera al vuelo si hace falta).
app.get('/api/catalogo/:filename', async (req, res) => {
  const { filename } = req.params;
  if (!isSafeFilename(filename) || !filename.endsWith('.html')) {
    return res.status(400).send('Archivo inválido');
  }
  if (!canViewHistorico(req, filename)) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }
  const filePath = join(DATA_DIR, 'storage', 'historico', filename);
  
  if (!existsSync(filePath)) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }
  
  try {
    const demo = await obtenerDemoParaLang(filename, req.query.lang, { db });
    if (!demo) return res.status(404).json({ error: 'Archivo no encontrado' });
    sendInvitationHtml(res, demo.html);
  } catch (error) {
    console.error('[CATALOGO] Error sirviendo demo:', error);
    res.status(500).send('Error interno del servidor');
  }
});

// GET /preview/:filename - Vista completa de invitación del catálogo (página web)
// GET /__og/:filename?t=<token> — ruta interna para el screenshot service:
// sirve una invitación del histórico por HTTP (no file://) para que sus
// recursos absolutos (/img/…, fuentes) resuelvan en el puppeteer local.
// Solo accesible con token de un solo uso generado por el servicio de capturas.
app.get('/__og/:filename', (req, res) => {
  const { filename } = req.params;
  const t = String(req.query.t || '');
  const esLocal = req.ip === '127.0.0.1' || req.ip === '::1' || req.ip === '::ffff:127.0.0.1' || req.socket.remoteAddress === '127.0.0.1';
  if (!esLocal || !t || !screenshotOgTokens.has(t)) {
    return res.status(404).end();
  }
  screenshotOgTokens.delete(t); // un solo uso
  if (!isSafeFilename(filename) || !filename.endsWith('.html')) {
    return res.status(400).send('Archivo inválido');
  }
  const filePath = join(DATA_DIR, 'storage', 'historico', filename);
  if (!existsSync(filePath)) {
    return res.status(404).send('Archivo no encontrado');
  }
  sendInvitationHtml(res, readFileSync(filePath, 'utf-8'));
});

app.get('/preview/:filename', async (req, res) => {
  const { filename } = req.params;
  if (!isSafeFilename(filename) || !filename.endsWith('.html')) {
    return res.status(400).send('Archivo inválido');
  }
  if (!canViewHistorico(req, filename)) {
    return res.status(404).send('Archivo no encontrado');
  }
  const filePath = join(DATA_DIR, 'storage', 'historico', filename);
  
  if (!existsSync(filePath)) {
    return res.status(404).send('Archivo no encontrado');
  }
  
  try {
    const demo = await obtenerDemoParaLang(filename, req.query.lang, { db });
    if (!demo) return res.status(404).send('Archivo no encontrado');
    sendInvitationHtml(res, demo.html);
  } catch (error) {
    console.error('[CATALOGO] Error sirviendo preview:', error);
    res.status(500).send('Error interno del servidor');
  }
});

// GET /api/catalogo/slug/:eventType/:slug - Obtener datos SEO de invitación por slug (público)
// GET /api/plans - Lista pública de planes activos (para landing SEO).
// No requiere auth. Devuelve plan_slug, plan_name, invites_included,
// generation_credits, iteration_credits, has_rsvp y disenos_ia (los diseños
// nuevos con IA que da cada plan). Sin precios. Si la columna is_active no
// existe en la DB (migracion fallida), hace fallback a todos.
app.get('/api/plans', (req, res) => {
  try {
    let plans;
    try {
      plans = db.prepare(`
        SELECT plan_slug, plan_name, invites_included, generation_credits,
               iteration_credits, has_rsvp, disenos_ia
        FROM plan_config WHERE is_active = 1 ORDER BY rowid
      `).all();
    } catch (e) {
      // Columna is_active ausente: fallback sin filtro
      console.warn('⚠️ /api/plans: is_active no disponible, devolviendo todos:', e.message);
      plans = db.prepare(`
        SELECT plan_slug, plan_name, invites_included, generation_credits,
               iteration_credits, has_rsvp, disenos_ia
        FROM plan_config ORDER BY rowid
      `).all();
    }
    // "Creativa" era un error de nombre: se muestra siempre como "Creativo".
    const visibles = plans.map((p) => (/^(?:plan\s+)?creativ[ao]$/i.test(String(p.plan_name || '').trim())
      ? { ...p, plan_name: String(p.plan_name).replace(/creativ[ao]$/i, 'Creativo') }
      : p));
    res.json({ plans: visibles });
  } catch (e) {
    console.error('Error en /api/plans:', e);
    res.status(500).json({ error: 'Error al obtener planes' });
  }
});

app.get('/api/catalogo/slug/:eventType/:slug', (req, res) => {
  try {
    const fullSlug = `${req.params.eventType}/${req.params.slug}`;
    const item = db.prepare('SELECT * FROM catalogo WHERE slug = ? AND starred = 1').get(fullSlug);

    if (!item) {
      return res.status(404).json({ error: 'Invitación no encontrada en el catálogo' });
    }

    let seoSections = null;
    try {
      seoSections = item.seo_content_json ? JSON.parse(item.seo_content_json) : null;
    } catch (e) {
      seoSections = null;
    }

    let structuredData = null;
    try {
      structuredData = item.structured_data ? JSON.parse(item.structured_data) : null;
    } catch (e) {
      structuredData = null;
    }

    let userData = {};
    try {
      userData = item.user_data ? JSON.parse(item.user_data) : {};
    } catch (e) {
      userData = {};
    }

    res.json({
      ...item,
      seo_content_json: seoSections,
      structured_data: structuredData,
      user_data: userData
    });
    console.log('[SEO-LANDING] filename=', item?.filename, 'sections=', Object.keys(seoSections?.sections || {}).length);
  } catch (error) {
    console.error('Error obteniendo invitación por slug:', error);
    res.status(500).json({ error: 'Error al obtener invitación' });
  }
});

// ==================== CREACIÓN POR EVENTO (flujo de 7 pasos) ====================
// Evento → paquete de conocimiento del evento → formulario dinámico → módulos
// certificados → imágenes (Nano Banana) → datos → composición. Ver server/composeRoutes.js.
app.use(createComposeRouter({ authMiddleware, ensureUserInDB }));

// ==================== SERVICE API (consumido por Laravel) ====================

const serviceMiddleware = (req, res, next) => {
  const configuredToken = process.env.API_SERVICE_TOKEN;

  if (!configuredToken) {
    console.log('❌ SERVICE API: API_SERVICE_TOKEN no configurado en variables de entorno');
    return res.status(503).json({ error: 'API_SERVICE_TOKEN no configurado en el servidor' });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader) {
    console.log('❌ SERVICE API: No se recibio Authorization header');
    return res.status(401).json({ error: 'Authorization header requerido' });
  }

  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
  // Comparación en tiempo constante; nunca se escriben partes del token en los logs.
  if (!safeEqual(token, configuredToken)) {
    console.log('❌ SERVICE API: Token de servicio no coincide');
    return res.status(401).json({ error: 'Token de servicio invalido' });
  }

  console.log('✅ SERVICE API: Token validado correctamente');
  next();
};

// GET /api/service/users - Lista todos los usuarios con sus planes y conteo de invitaciones
app.get('/api/service/users', serviceMiddleware, (req, res) => {
  try {
    const users = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();

    const result = users.map(user => {
      syncUserInvitationsCount(user.user_id);

      const rawPlans = db.prepare('SELECT * FROM user_plans WHERE user_id = ?').all(user.user_id);
      const plans = rawPlans.map(p => {
        // Solo la destacada (is_active = 1) es la activa; un borrador o una
        // guardada privada nunca se publican solos.
        const active = db.prepare('SELECT * FROM invitations WHERE user_id = ? AND purchase_id = ? AND is_active = 1 LIMIT 1').get(user.user_id, p.purchase_id);

        return {
          purchase_id: p.purchase_id,
          plan_slug: p.plan_slug,
          plan_name: p.plan_name,
          invites_included: p.invites_included,
          invites_used: p.invites_used,
          invites_available: Math.max(0, p.invites_included - p.invites_used),
          generation_credits: p.generation_credits,
          generation_used: p.generation_used,
          generation_available: Math.max(0, p.generation_credits - p.generation_used),
          iteration_credits: p.iteration_credits,
          iteration_used: p.iteration_used,
          iteration_available: Math.max(0, p.iteration_credits - p.iteration_used),
          active_invitation: active ? {
            filename: active.filename,
            slug: active.slug,
            public_url: `${enlacePublico(active.slug)}`,
            event_type: active.event_type,
            event_domain: active.event_domain || null,
            event_date: active.event_date || null,
            event_time: active.event_time || null
          } : null
        };
      });

      const invitationCount = db.prepare('SELECT COUNT(*) as count FROM invitations WHERE user_id = ?').get(user.user_id)?.count || 0;

      return {
        user_id: user.user_id,
        name: user.name,
        created_at: user.created_at,
        invitation_count: invitationCount,
        plans
      };
    });

    res.json({ users: result, total: result.length });
  } catch (error) {
    console.error('Error en /api/service/users:', error);
    res.status(500).json({ error: 'Error al obtener usuarios' });
  }
});

// GET /api/service/users/:userId - Detalle completo de un usuario
// Contrato con la app de confirmaciones: cada invitación va completa (16
// campos) y con los mismos datos en los tres lugares donde aparece: la activa
// de cada compra, las de cada compra y la lista de todas.
app.get('/api/service/users/:userId', serviceMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isSafeId(userId)) {
      return res.status(400).json({ error: 'Parámetros inválidos' });
    }
    const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);

    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    syncUserInvitationsCount(userId);

    // Asegura que cada archivo guardado tenga su fila (con su id estable).
    const lista = getUserInvitations(userId);

    // Lo que dice cada invitación guardada (fecha, lugar…) y cuándo se editó
    // por última vez. Se lee del HTML: ahí está siempre la última versión.
    const filas = db.prepare('SELECT * FROM invitations WHERE user_id = ?').all(userId);
    const archivos = await leerArchivos(join(storagePath, userId), filas);
    const filaPorArchivo = new Map(filas.map((f) => [f.filename, f]));

    // El plan más reciente (compra con número mayor) va primero: es el que el
    // panel y el editor toman por defecto.
    const rawPlans = db.prepare('SELECT * FROM user_plans WHERE user_id = ? ORDER BY CAST(purchase_id AS INTEGER) DESC, id DESC').all(userId);
    const plans = rawPlans.map(p => getPlanWithInvitation(p, userId, { archivos }));

    const invitations = lista.map(inv => {
      const fila = filaPorArchivo.get(inv.filename);
      const leido = fila ? (archivos.get(fila.id) || null) : null;
      return objetoDeInvitacion({
        fila: fila || { filename: inv.filename, slug: inv.slug, event_type: inv.event_type, purchase_id: inv.purchase_id, plan_slug: inv.plan_slug, is_active: inv.is_active },
        public_url: inv.publicUrl,
        purchase_id: inv.purchase_id,
        plan_slug: inv.plan_slug,
        size: leido ? leido.size : inv.size,
        created_at: inv.created_at,
        archivo: leido
      });
    });

    res.json({
      user_id: user.user_id,
      name: user.name,
      created_at: user.created_at,
      plans,
      invitations
    });
  } catch (error) {
    console.error('Error en /api/service/users/:userId:', error);
    res.status(500).json({ error: 'Error al obtener usuario' });
  }
});

// ==================== ADMIN ENDPOINTS ====================

const adminMiddleware = (req, res, next) => {
  const authHeader = req.headers.authorization;
  
  if (!authHeader) {
    return res.status(401).json({ error: 'No autenticado' });
  }
  
  const token = authHeader.replace('Bearer ', '');
  
  if (!token) {
    return res.status(401).json({ error: 'Token requerido' });
  }
  
  // Verificar token en la tabla de sesiones de admin
  const stmt = db.prepare('SELECT admin_id FROM admin_sessions WHERE token = ? AND expires_at > ?');
  const session = stmt.get(token, new Date().toISOString());
  
  if (!session) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
  
  req.adminId = session.admin_id;
  next();
};

// POST /api/catalogo/:id/star - Marcar invitación del catálogo como seleccionada
app.post('/api/catalogo/:id/star', adminMiddleware, (req, res) => {
  const { id } = req.params;
  const stmt = db.prepare('UPDATE catalogo SET starred = 1 WHERE id = ?');
  stmt.run(id);
  // Auto-generar las imágenes del diseño (foto del héroe e imagen para
  // compartir): sin ellas la tarjeta del listado sale sin foto. Solo cuando el
  // ítem ya tiene slug; si no, el botón "Generar SEO" del admin crea slug + imágenes.
  const item = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id);
  if (item && item.filename && item.slug) {
    import('./ssr/imagenesDiseno.js').then(async ({ imagenesDelDiseno }) => {
      try {
        if (await imagenesDelDiseno(item)) console.log('📸 imágenes auto-generadas al destacar:', item.slug);
      } catch (e) {
        console.warn('[STAR] imágenes auto falló (se puede regenerar desde el admin):', e.message);
      }
    }).catch(() => {});
  }
  res.json({ success: true });
});

// DELETE /api/catalogo/:id/star - Quitar selección de invitación del catálogo
app.delete('/api/catalogo/:id/star', adminMiddleware, (req, res) => {
  const { id } = req.params;
  const stmt = db.prepare('UPDATE catalogo SET starred = 0 WHERE id = ?');
  stmt.run(id);
  res.json({ success: true });
});

// DELETE /api/admin/catalogo/historial — Borra todos los .html del historico
// y limpia la tabla catalogo. DEBE registrarse antes del DELETE /:id para que
// Express no capture "historial" como valor de :id. Funcion de mantenimiento
// cuando el historial crecio demasiado o contiene invitaciones viejas
// incompatibles que rompen el GET /api/catalogo.
app.delete('/api/admin/catalogo/historial', adminMiddleware, (req, res) => {
  try {
    const { confirm } = req.body || {};
    if (confirm !== 'DELETE') {
      return res.status(400).json({ error: 'Confirmacion requerida: body { confirm: "DELETE" }' });
    }
    let deletedFiles = 0;
    if (existsSync(historicoPath)) {
      const files = readdirSync(historicoPath).filter(f => f.endsWith('.html'));
      for (const f of files) {
        try { unlinkSync(join(historicoPath, f)); deletedFiles++; } catch (e) {}
      }
    }
    let dbRowsDeleted = 0;
    try {
      const info = db.prepare('DELETE FROM catalogo').run();
      dbRowsDeleted = info.changes || 0;
    } catch (e) {
      console.error('Error limpiando tabla catalogo:', e);
    }
    console.log(`🧹 Historial limpiado: ${deletedFiles} archivos, ${dbRowsDeleted} filas en catalogo`);
    res.json({ success: true, deletedFiles, dbRowsDeleted });
  } catch (error) {
    console.error('Error limpiando historial:', error);
    res.status(500).json({ error: 'Error al limpiar historial', details: error.message });
  }
});

// DELETE /api/admin/catalogo/:id - Eliminar invitación del catálogo
app.delete('/api/admin/catalogo/:id', adminMiddleware, (req, res) => {
  const { id } = req.params;
  const stmt = db.prepare('SELECT * FROM catalogo WHERE id = ?');
  const item = stmt.get(id);
  if (!item) {
    return res.status(404).json({ error: 'Invitación no encontrada en catálogo' });
  }
  const filePath = join(historicoPath, item.filename);
  if (existsSync(filePath)) {
    unlinkSync(filePath);
  }
  const deleteStmt = db.prepare('DELETE FROM catalogo WHERE id = ?');
  deleteStmt.run(id);
  res.json({ success: true });
});

// La página en inglés se prepara sola en segundo plano al publicar o al
// cambiar los datos de un diseño publicado. Así entra al sitemap en los dos
// idiomas sin esperar a que alguien abra por primera vez la dirección en
// inglés; si falla (por ejemplo, sin llave de Google), se genera igual que
// antes en la primera visita a esa dirección.
const prepararPaginaEn = (id) => {
  import('./ssr/paginaEnCatalogo.js')
    .then(({ asegurarPaginaEnDeCatalogo }) => asegurarPaginaEnDeCatalogo(db, id, { publicUrl: getPublicUrl() }))
    .then((r) => {
      if (r?.actualizada) console.log(`[CATALOGO-EN] Página EN lista al publicar: ${r.slug} (${r.traducidos} textos)`);
      else if (r?.completo === false) console.log(`[CATALOGO-EN] Página EN pendiente para ${r.slug}: sin traducción disponible`);
    })
    .catch((error) => console.warn(`[CATALOGO-EN] No se pudo preparar la página EN del diseño ${id}:`, error.message));
};

const resumenDemoEn = (filename, r = {}) => ({
  filename,
  completa: !!r.completa,
  vigente: !!r.vigente,
  escrito: !!r.escrito,
  traducidos: r.traducidos || 0,
  errores: r.errores || 0,
  sinTraducir: r.sinTraducir || 0,
  pendientes: (r.pendientes || []).slice(0, 12),
  motivo: r.motivo || ''
});

// POST /api/admin/catalogo/demos/reparar — quita "?lock=N" de las imágenes y
// cambia los textos de ejemplo ("Nombre Apellido"…) por nombres/lugares
// realistas en las demos ES del catálogo. Respaldan el archivo anterior.
app.post('/api/admin/catalogo/demos/reparar', adminMiddleware, (req, res) => {
  try {
    const body = req.body || {};
    const ids = Array.isArray(body.ids) ? body.ids.map((x) => parseInt(x, 10)).filter(Boolean) : null;
    const r = repararDemosCatalogo(db, { ids });
    console.log(`[DEMO-ES] Demos reparadas: ${r.reparados}/${r.total}`);
    res.json({ success: true, ...r });
  } catch (error) {
    console.error('[DEMO-ES] Error reparando demos:', error);
    res.status(500).json({ error: 'Error reparando las demos del catálogo' });
  }
});

// POST /api/admin/catalogo/demos/en — genera (o actualiza) la versión en
// inglés de las demos del catálogo. Body opcional: { ids?: number[], forzar?: boolean }.
// Sin ids recorre todos los diseños destacados.
app.post('/api/admin/catalogo/demos/en', adminMiddleware, async (req, res) => {
  try {
    const body = req.body || {};
    const ids = Array.isArray(body.ids) ? body.ids.map((x) => parseInt(x, 10)).filter(Boolean) : null;
    const forzar = !!body.forzar;
    const filas = ids && ids.length
      ? db.prepare(`SELECT id, filename FROM catalogo WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids)
      : db.prepare('SELECT id, filename FROM catalogo WHERE starred = 1 ORDER BY id').all();
    const resultados = [];
    let siguiente = 0;
    const correr = async () => {
      while (siguiente < filas.length) {
        const item = filas[siguiente++];
        try {
          const r = await asegurarDemoEn(item.filename, { db, forzar });
          resultados.push({ id: item.id, ...resumenDemoEn(item.filename, r) });
        } catch (e) {
          console.error(`[DEMO-EN] Error con ${item.filename}:`, e.message);
          resultados.push({ id: item.id, filename: item.filename, completa: false, error: e.message });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(2, filas.length)) }, correr));
    resultados.sort((a, b) => a.id - b.id);
    const completos = resultados.filter((x) => x.completa).length;
    console.log(`[DEMO-EN] Demos EN listas: ${completos}/${resultados.length}`);
    res.json({ success: true, total: resultados.length, completos, resultados });
  } catch (error) {
    console.error('[DEMO-EN] Error generando demos EN:', error);
    res.status(500).json({ error: 'Error generando las demos en inglés' });
  }
});

// POST /api/admin/catalogo/:id/demo-en — versión en inglés de una demo.
app.post('/api/admin/catalogo/:id/demo-en', adminMiddleware, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = db.prepare('SELECT id, filename FROM catalogo WHERE id = ?').get(id);
    if (!item) return res.status(404).json({ error: 'Invitación no encontrada en catálogo' });
    const forzar = !!req.body?.forzar;
    const r = await asegurarDemoEn(item.filename, { db, forzar });
    res.json({ success: true, id: item.id, ...resumenDemoEn(item.filename, r) });
  } catch (error) {
    console.error('[DEMO-EN] Error generando demo EN:', error);
    res.status(500).json({ error: 'Error generando la demo en inglés' });
  }
});

// POST /api/admin/catalogo/paginas-en — regenera las páginas EN de los
// diseños publicados (después de reparar demos o estrenar la versión con
// demo en inglés). Body opcional: { ids?: number[] }.
app.post('/api/admin/catalogo/paginas-en', adminMiddleware, async (req, res) => {
  try {
    const body = req.body || {};
    const ids = Array.isArray(body.ids) ? body.ids.map((x) => parseInt(x, 10)).filter(Boolean) : null;
    const filas = ids && ids.length
      ? db.prepare(`SELECT id FROM catalogo WHERE id IN (${ids.map(() => '?').join(',')}) AND starred = 1 ORDER BY id`).all(...ids)
      : db.prepare('SELECT id FROM catalogo WHERE starred = 1 AND slug IS NOT NULL ORDER BY id').all();
    const { asegurarPaginaEnDeCatalogo } = await import('./ssr/paginaEnCatalogo.js');
    const resultados = [];
    for (const fila of filas) {
      try {
        const r = await asegurarPaginaEnDeCatalogo(db, fila.id, { publicUrl: getPublicUrl() });
        resultados.push({ id: fila.id, ...r });
      } catch (e) {
        resultados.push({ id: fila.id, actualizada: false, error: e.message });
      }
    }
    const actualizadas = resultados.filter((x) => x.actualizada || x.vigente).length;
    console.log(`[CATALOGO-EN] Páginas EN preparadas: ${actualizadas}/${resultados.length}`);
    res.json({ success: true, total: resultados.length, actualizadas, resultados });
  } catch (error) {
    console.error('[CATALOGO-EN] Error regenerando páginas EN:', error);
    res.status(500).json({ error: 'Error regenerando las páginas en inglés' });
  }
});

// POST /api/admin/catalogo/:id/pagina-en — prepara la página EN de un diseño.
app.post('/api/admin/catalogo/:id/pagina-en', adminMiddleware, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { asegurarPaginaEnDeCatalogo } = await import('./ssr/paginaEnCatalogo.js');
    const r = await asegurarPaginaEnDeCatalogo(db, id, { publicUrl: getPublicUrl() });
    res.json({ success: true, id, ...r });
  } catch (error) {
    console.error('[CATALOGO-EN] Error preparando página EN:', error);
    res.status(500).json({ error: 'Error preparando la página en inglés' });
  }
});

// POST /api/admin/catalogo/:id/generate-seo — publica la página de producto
// del diseño. Todo sale de su perfil, leído de la demo: el evento, el tema,
// los colores, la dirección, el título, el encabezado y la descripción. Ya no
// se le piden a la IA (la dirección salía con un tema distinto del título y,
// sin llave o sin créditos de Google, no se podía publicar).
app.post('/api/admin/catalogo/:id/generate-seo', adminMiddleware, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const catalogoItem = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id);
    if (!catalogoItem) {
      return res.status(404).json({ error: 'Invitación no encontrada en catálogo' });
    }

    const htmlFilePath = join(historicoPath, catalogoItem.filename);
    if (!existsSync(htmlFilePath)) {
      return res.status(404).json({ error: 'Archivo HTML de la invitación no encontrado en histórico' });
    }
    const htmlContent = readFileSync(htmlFilePath, 'utf-8');

    const { publicarDiseno } = await import('./ssr/adminCatalogo.js');
    const publicado = publicarDiseno(db, id);
    const finalSlug = publicado.slug;
    if (publicado.slugAnterior) console.log(`↪️ la dirección anterior sigue redirigiendo: /catalogo/${publicado.slugAnterior}`);
    for (const aviso of publicado.avisos) console.log(`[AVISO DEMO] ${catalogoItem.filename}: ${aviso.mensaje}`);

    // La tarjeta del histórico conserva los datos de la demo de donde nació
    // (fecha, lugar, festejado). La página de producto no los usa.
    // Limpiar base64 para que extractMetadataFromHTML/extractUserDataFromHTML
    // no procesen megabytes de imagenes (evita OOM).
    const cleanHtml = htmlContent.replace(
      /data:image\/[a-zA-Z0-9.+-]+;base64,[^"')\s]+/g,
      'data:image/placeholder'
    );
    const htmlMeta = extractMetadataFromHTML(cleanHtml);

    let seoCard = {};
    try {
      seoCard = catalogoItem.seo_card ? JSON.parse(catalogoItem.seo_card) : {};
    } catch (e) {
      console.warn('Error parseando seo_card para SEO:', e);
      seoCard = {};
    }
    // Fallback: si no hay card (filas antiguas), construir desde catálogo + cleanHtml.
    if (!seoCard || Object.keys(seoCard).length === 0) {
      const userData = extractUserDataFromHTML(cleanHtml);
      seoCard = {
        eventType: publicado.perfil.event.label,
        theme: publicado.perfil.theme.label || 'Elegante',
        primaryColor: '',
        secondaryColor: '',
        names: userData.names || '',
        title: catalogoItem.title || htmlMeta.title || '',
        slugSuggestion: '',
        description: ''
      };
    }
    db.prepare(`
      UPDATE catalogo SET
        event_date = COALESCE(NULLIF(event_date, ''), ?),
        event_time = COALESCE(NULLIF(event_time, ''), ?),
        user_data = COALESCE(NULLIF(user_data, ''), ?)
      WHERE id = ?
    `).run(
      seoCard.eventDate || '',
      seoCard.eventTime || '',
      JSON.stringify(seoCard),
      id
    );

    console.log(`✅ Página de producto publicada para catálogo ID ${id}, slug: ${finalSlug} (${publicado.seo.title})`);

    // Imágenes del diseño: foto del héroe e imagen para compartir (no bloquea
    // el resultado: si no hay navegador disponible, la página queda sin ellas
    // y se vuelven a intentar al mostrarse).
    try {
      const { imagenesDelDiseno } = await import('./ssr/imagenesDiseno.js');
      // La dirección puede acabar de nacer: las imágenes se nombran por ella.
      const imagenes = await imagenesDelDiseno(db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id), { forzar: true });
      if (imagenes) console.log(`📸 imágenes listas para ${finalSlug}`);
    } catch (shotError) {
      console.warn('[SCREENSHOT] omitido en generate-seo:', shotError.message);
    }

    // Avisos de la demo (textos de otro evento, en inglés, de otro diseño): la
    // página ya está publicada; el administrador los ve para corregir la demo.
    res.json({ success: true, slug: finalSlug, avisos: publicado.avisos });
    prepararPaginaEn(id);
  } catch (error) {
    console.error('❌ Error generando SEO:', error);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Error al generar landing page SEO', details: error.message });
  }
});

// POST /api/admin/catalogo/:id/screenshot — repite las imágenes de una
// plantilla del catálogo: la foto del héroe y la imagen para compartir.
app.post('/api/admin/catalogo/:id/screenshot', adminMiddleware, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id);
    if (!item || !item.slug || !item.filename) {
      return res.status(404).json({ error: 'Plantilla no encontrada o sin slug/filename' });
    }
    const { imagenesDelDiseno, imagenCompartir } = await import('./ssr/imagenesDiseno.js');
    const { lastCaptureError } = await import('./screenshotService.js');
    const hechas = await imagenesDelDiseno(item, { forzar: true });
    if (!hechas) {
      return res.status(500).json({ error: 'No se pudo capturar el screenshot', details: lastCaptureError() || 'causa desconocida' });
    }
    res.json({ success: true, slug: item.slug, image: imagenCompartir(item.slug, '') });
  } catch (error) {
    console.error('Error generando screenshot:', error);
    res.status(500).json({ error: 'Error generando screenshot', details: error.message });
  }
});

// ============================================================================
// GENERADOR DE MÓDULOS (independiente — no toca el proceso agéntico de
// invitaciones). LLM rotation OpenRouter/NVIDIA + pipeline con validación.
// ============================================================================
const maskKey = (k) => (k ? `${k.slice(0, 6)}…${k.slice(-4)}` : '');

// GET /api/admin/module-generator/status — rotator + keys + tipos disponibles
app.get('/api/admin/module-generator/status', adminMiddleware, async (req, res) => {
  try {
    const { llmRotator } = await import('./llmRotator.js');
    await llmRotator.refreshCatalog().catch(() => null);
    const cfg = db.prepare('SELECT openrouter_api_key, nvidia_api_key FROM admin_config WHERE id = 1').get() || {};
    const { KNOWN_MODULE_TYPES } = await import('./ragModuleValidator.js');
    res.json({
      keys: {
        openrouter: maskKey(cfg.openrouter_api_key || ''),
        nvidia: maskKey(cfg.nvidia_api_key || '')
      },
      moduleTypes: KNOWN_MODULE_TYPES,
      rotator: llmRotator.getStatus()
    });
  } catch (error) {
    console.error('[MODULE-GEN status] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/catalogo/:id/diseno — lo que el administrador revisa antes
// de publicar: el evento, el tema y el nombre detectados, la dirección y los
// textos que saldrían de ellos, y los avisos de la demo.
app.get('/api/admin/catalogo/:id/diseno', adminMiddleware, async (req, res) => {
  try {
    const { revisionDelDiseno } = await import('./ssr/adminCatalogo.js');
    res.json(revisionDelDiseno(db, parseInt(req.params.id, 10)));
  } catch (error) {
    console.error('[PERFIL] Error leyendo el diseño:', error);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Error leyendo los datos del diseño' });
  }
});

// POST /api/admin/catalogo/:id/diseno — confirma el tipo de evento, el tema o
// el nombre del diseño y, si viene "demo", reemplaza la demo por una
// corregida (el archivo anterior queda respaldado). Lo que no se manda se
// conserva. La dirección, el título y el encabezado salen de esos datos.
app.post('/api/admin/catalogo/:id/diseno', adminMiddleware, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const cuerpo = req.body || {};
    const cambios = {};
    for (const campo of ['event', 'theme', 'design_name', 'demo', 'descripcion']) if (cuerpo[campo] !== undefined) cambios[campo] = cuerpo[campo];
    const { confirmarDiseno } = await import('./ssr/adminCatalogo.js');
    const resultado = confirmarDiseno(db, id, cambios);
    console.log(`[PERFIL] id=${id} → evento:${resultado.perfil.event.key} tema:${resultado.perfil.theme.key || '-'} nombre:${resultado.perfil.design_name} slug:${resultado.slug}${resultado.respaldo ? ` (demo respaldada: ${resultado.respaldo})` : ''}`);
    for (const aviso of resultado.avisos) console.log(`[AVISO DEMO] id=${id}: ${aviso.mensaje}`);
    try {
      const { imagenesDelDiseno } = await import('./ssr/imagenesDiseno.js');
      await imagenesDelDiseno(db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id), { forzar: true });
    } catch (e) { console.warn('[PERFIL] imágenes pendientes (regenerar desde el admin):', e.message); }
    res.json({
      success: true,
      slug: resultado.slug,
      slugAnterior: resultado.slugAnterior,
      respaldo: resultado.respaldo,
      avisos: resultado.avisos,
      titulo: resultado.seo.title,
      h1: resultado.seo.h1,
      descripcion: resultado.seo.meta,
      event: resultado.perfil.event.key,
      theme: resultado.perfil.theme.key,
      design_name: resultado.perfil.design_name
    });
    // Si el diseño ya estaba publicado, su página en inglés cambió de huella:
    // se vuelve a preparar en segundo plano para que no salga del sitemap.
    prepararPaginaEn(id);
  } catch (error) {
    console.error('[PERFIL] Error confirmando el diseño:', error);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Error confirmando los datos del diseño' });
  }
});

// POST /api/admin/catalogo/:id/build-profile — reconstruye el perfil del
// HTML real de la invitación y guarda lo que sale de él (dirección, título,
// encabezado, descripción; la dirección anterior sigue redirigiendo). Acepta
// "event" para corregir la clasificación. Lo confirmado a mano se conserva.
app.post('/api/admin/catalogo/:id/build-profile', adminMiddleware, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { confirmarDiseno } = await import('./ssr/adminCatalogo.js');
    const hecho = confirmarDiseno(db, id, req.body && req.body.event ? { event: req.body.event } : {});
    const slugFinal = hecho.slug;
    const perfil = hecho.perfil;
    const seo = hecho.seo;
    const oldSlugs = hecho.slugAnterior ? [hecho.slugAnterior] : [];
    const html = readFileSync(join(DATA_DIR, 'storage', 'historico', db.prepare('SELECT filename FROM catalogo WHERE id = ?').get(id).filename), 'utf-8');
    console.log(`[PERFIL] id=${id} → evento:${perfil.event.key} tema:${perfil.theme.key || '-'} colores:${(perfil.colors.main || []).map((c) => c.name).join(',')} slug:${slugFinal}`);
    for (const aviso of hecho.avisos) console.log(`[AVISO DEMO] id=${id}: ${aviso.mensaje}`);

    // Imágenes para la dirección nueva. El nombre, el tema o los colores pueden
    // haber cambiado: la imagen para compartir se repite.
    try {
      const { imagenesDelDiseno } = await import('./ssr/imagenesDiseno.js');
      await imagenesDelDiseno(db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id), { forzar: true });
    } catch (e) { console.warn('[PERFIL] imágenes pendientes (regenerar desde el admin):', e.message); }

    // Compuerta de unicidad contra las demás publicadas
    const { uniquenessGate } = await import('./ssr/uniqueness.js');
    const { renderProductPage } = await import('./ssr/product-page.js');
    const actualizado = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id);
    const otras = db.prepare('SELECT * FROM catalogo WHERE starred = 1 AND slug IS NOT NULL AND id != ?').all(id);
    const publicUrl = getPublicUrl();
    const candidata = {
      url: `/catalogo/${slugFinal}`,
      html: renderProductPage(actualizado, { db, publicUrl, requestPath: `/catalogo/${slugFinal}`, invitationHtml: html }),
      title: seo.title, metaDescription: seo.meta, h1: seo.h1, imageAlt: '', primaryQuery: perfil.primary_query
    };
    const publicadas = otras.map((o) => {
      let p = null;
      try { p = JSON.parse(o.design_profile || 'null'); } catch { /* sin perfil */ }
      let oHtml = '';
      try {
        const f = join(DATA_DIR, 'storage', 'historico', o.filename);
        if (existsSync(f)) oHtml = readFileSync(f, 'utf-8').slice(0, 200000);
      } catch { /* sin archivo */ }
      return {
        url: `/catalogo/${o.slug}`,
        html: renderProductPage(o, { db, publicUrl, requestPath: `/catalogo/${o.slug}`, invitationHtml: oHtml }),
        title: o.seo_title || '', metaDescription: o.meta_description || '', h1: o.h1 || o.seo_title || '',
        imageAlt: '', primaryQuery: p?.primary_query || ''
      };
    });
    const fallos = uniquenessGate(candidata, publicadas);

    res.json({ success: true, perfil, slug: slugFinal, oldSlugs, uniqueness: { fallos, pasa: fallos.length === 0 } });
    prepararPaginaEn(id);
  } catch (error) {
    console.error('[PERFIL] Error:', error);
    res.status(500).json({ error: 'Error construyendo el perfil', details: error.message });
  }
});

// GET /api/admin/catalogo/uniqueness-report — similitud entre TODAS las
// páginas de producto publicadas (F3): vigilancia de duplicados.
app.get('/api/admin/catalogo/uniqueness-report', adminMiddleware, async (req, res) => {
  try {
    const { shingles, jaccard, textosDePagina } = await import('./ssr/uniqueness.js');
    const { renderProductPage } = await import('./ssr/product-page.js');
    const publicUrl = getPublicUrl();
    const items = db.prepare('SELECT * FROM catalogo WHERE starred = 1 AND slug IS NOT NULL').all();
    const paginas = items.map((it) => {
      let h = '';
      try {
        const f = join(DATA_DIR, 'storage', 'historico', it.filename);
        if (existsSync(f)) h = readFileSync(f, 'utf-8').slice(0, 200000);
      } catch { /* sin archivo */ }
      const t = textosDePagina(renderProductPage(it, { db, publicUrl, requestPath: `/catalogo/${it.slug}`, invitationHtml: h }));
      return { url: `/catalogo/${it.slug}`, main: shingles(t.mainText), zone: shingles(t.zoneText) };
    });
    const pares = [];
    for (let i = 0; i < paginas.length; i++) {
      for (let j = i + 1; j < paginas.length; j++) {
        pares.push({
          a: paginas[i].url, b: paginas[j].url,
          full: Number(jaccard(paginas[i].main, paginas[j].main).toFixed(2)),
          zone: Number(jaccard(paginas[i].zone, paginas[j].zone).toFixed(2)),
          ok: jaccard(paginas[i].main, paginas[j].main) <= 0.60 && jaccard(paginas[i].zone, paginas[j].zone) <= 0.25
        });
      }
    }
    res.json({ pares, todasOk: pares.every((p) => p.ok) });
  } catch (error) {
    console.error('[UNIQUENESS] Error:', error);
    res.status(500).json({ error: 'Error generando el reporte', details: error.message });
  }
});

// POST /api/admin/module-generator/keys — guardar API keys de los proveedores.
// Tras guardar refresca el catálogo FORZADO para que los modelos del proveedor
// nuevo (p. ej. NVIDIA) aparezcan de inmediato, sin esperar el TTL de 10 min.
app.post('/api/admin/module-generator/keys', adminMiddleware, async (req, res) => {
  try {
    const { openrouter_api_key, nvidia_api_key } = req.body || {};
    const sets = [];
    const params = [];
    if (typeof openrouter_api_key === 'string') { sets.push('openrouter_api_key = ?'); params.push(openrouter_api_key.trim()); }
    if (typeof nvidia_api_key === 'string') { sets.push('nvidia_api_key = ?'); params.push(nvidia_api_key.trim()); }
    if (sets.length === 0) return res.status(400).json({ error: 'Sin campos para actualizar' });
    db.prepare(`UPDATE admin_config SET ${sets.join(', ')} WHERE id = 1`).run(...params);
    const cfg = db.prepare('SELECT openrouter_api_key, nvidia_api_key FROM admin_config WHERE id = 1').get() || {};
    const { llmRotator } = await import('./llmRotator.js');
    await llmRotator.refreshCatalog({ force: true }).catch((e) => console.warn('[ROTATOR] refresh tras guardar keys:', e.message));
    const { KNOWN_MODULE_TYPES } = await import('./ragModuleValidator.js');
    res.json({
      success: true,
      keys: { openrouter: maskKey(cfg.openrouter_api_key || ''), nvidia: maskKey(cfg.nvidia_api_key || '') },
      moduleTypes: KNOWN_MODULE_TYPES,
      rotator: llmRotator.getStatus()
    });
  } catch (error) {
    console.error('[MODULE-GEN keys] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/rotator — acciones del rotador
app.post('/api/admin/module-generator/rotator', adminMiddleware, async (req, res) => {
  try {
    const { llmRotator } = await import('./llmRotator.js');
    const { action } = req.body || {};
    let result;
    if (action === 'rotate') result = llmRotator.forceRotate();
    else if (action === 'reset-cooldowns') { llmRotator.resetCooldowns(); result = { ok: true }; }
    else if (action === 'refresh-catalog') result = await llmRotator.refreshCatalog({ force: true });
    else if (action === 'benchmark') result = await llmRotator.runBenchmarks({ limit: 5 });
    else return res.status(400).json({ error: 'acción inválida' });
    res.json({ success: true, result: result ? { length: Array.isArray(result) ? result.length : undefined } : undefined, rotator: llmRotator.getStatus() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/generate-module — genera UN módulo
// (el frontend orquesta la lista seleccionada y muestra progreso en vivo)
app.post('/api/admin/module-generator/generate-module', adminMiddleware, async (req, res) => {
  try {
    const { moduleType, extraInstructions = '' } = req.body || {};
    const { KNOWN_MODULE_TYPES } = await import('./ragModuleValidator.js');
    if (!moduleType || !KNOWN_MODULE_TYPES.includes(moduleType)) {
      return res.status(400).json({ error: `moduleType inválido. Tipos: ${KNOWN_MODULE_TYPES.join(', ')}` });
    }
    const { generateModule } = await import('./moduleGeneratorService.js');
    const result = await generateModule(moduleType, { extraInstructions: String(extraInstructions || '').slice(0, 2000) });
    res.json(result);
  } catch (error) {
    console.error('[MODULE-GEN generate] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/module-generator/preview-images — pool de imágenes REALES del
// disco (/img) para el "Ejemplo real" del preview del generador: simula cómo
// quedarían los placeholders (fondos generated + imgs library) cuando el
// proceso agéntico los reemplace. SOLO LECTURA, no toca generación alguna.
app.get('/api/admin/module-generator/preview-images', adminMiddleware, (req, res) => {
  try {
    const imgRoot = join(__dirname, '..', 'img');
    const pool = [];
    const walk = (dir, prefix) => {
      let entries = [];
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.isDirectory()) walk(join(dir, e.name), `${prefix}${e.name}/`);
        else if (/\.(jpe?g|png|webp)$/i.test(e.name)) pool.push(`/img/${prefix}${e.name}`);
      }
    };
    walk(imgRoot, '');
    res.json({ images: pool.slice(0, 400) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/iterate — itera un módulo generado con
// instrucciones del admin (cambio dirigido): refine del MISMO pipeline
// (misión premium/rotator según configuración) + re-validación del contrato.
app.post('/api/admin/module-generator/iterate', adminMiddleware, async (req, res) => {
  try {
    const { html = '', instructions = '', moduleType = '' } = req.body || {};
    if (!html.trim() || !instructions.trim()) {
      return res.status(400).json({ error: 'Se requieren html e instructions' });
    }
    const { generateModuleIteration } = await import('./moduleGeneratorService.js');
    const result = await generateModuleIteration(html, {
      moduleType,
      instructions: String(instructions).slice(0, 2000)
    });
    res.json(result);
  } catch (error) {
    console.error('[MODULE-GEN iterate] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/results/:id/html — persiste un html
// iterado sobre un resultado guardado (la galería queda con la versión final).
app.post('/api/admin/module-generator/results/:id/html', adminMiddleware, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { html = '', styleName } = req.body || {};
    const row = db.prepare('SELECT id FROM module_generator_results WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Resultado no encontrado' });
    if (!html.trim()) return res.status(400).json({ error: 'html vacío' });
    db.prepare('UPDATE module_generator_results SET html = ?, style_name = COALESCE(?, style_name) WHERE id = ?')
      .run(html, styleName || null, id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/import — importa los módulos aprobados de
// la GENERACIÓN MANUAL al RAG (los de la galería de resultados usan
// /results/import). Restaurado: fue reemplazado por error al añadir los
// endpoints de lotes.
app.post('/api/admin/module-generator/import', adminMiddleware, async (req, res) => {
  try {
    const { modules = [] } = req.body || {};
    if (!Array.isArray(modules) || modules.length === 0) {
      return res.status(400).json({ error: 'Sin módulos para importar' });
    }
    const { importGeneratedModules } = await import('./moduleGeneratorService.js');
    const results = importGeneratedModules(modules, db);
    res.json({ success: results.every((r) => r.ok), results });
  } catch (error) {
    console.error('[MODULE-GEN import] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/models — allowlist manual de modelos del
// rotator. Si se define (array NO vacío), SOLO esos modelos se usan para TODA
// la generación del módulo generator. Vacío/null = rotación libre por ranking.
app.post('/api/admin/module-generator/models', adminMiddleware, async (req, res) => {
  try {
    const { allowedModels } = req.body || {};
    let clean = [];
    if (Array.isArray(allowedModels)) {
      clean = [...new Set(allowedModels
        .map((m) => String(m || '').trim().toLowerCase())
        .filter((m) => /^(openrouter|nvidia)::\S+$/i.test(m)))].slice(0, 15);
    }
    db.prepare('UPDATE admin_config SET rotator_allowed_models = ? WHERE id = 1').run(clean.length ? JSON.stringify(clean) : null);
    const { llmRotator } = await import('./llmRotator.js');
    res.json({ success: true, allowedModels: llmRotator.getStatus().allowedModels, rotator: llmRotator.getStatus() });
  } catch (error) {
    console.error('[MODULE-GEN models] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/premium — configurar/alternar el LLM premium
// directo (OpenAI-compatible: base_url + api_key + modelo, ej. Z.ai GLM).
// enabled=true lo usa TODO el generador (premium → fallback rotator si cae).
app.post('/api/admin/module-generator/premium', adminMiddleware, async (req, res) => {
  try {
    const { enabled, baseUrl, apiKey, model } = req.body || {};
    const current = db.prepare('SELECT premium_llm_base_url, premium_llm_api_key, premium_llm_model FROM admin_config WHERE id = 1').get() || {};
    const sets = ['premium_llm_enabled = ?'];
    const params = [enabled ? 1 : 0];
    if (typeof baseUrl === 'string') { sets.push('premium_llm_base_url = ?'); params.push(baseUrl.trim()); }
    // apiKey vacía = conservar la actual (la UI no reenvía el secreto)
    if (typeof apiKey === 'string' && apiKey.trim()) { sets.push('premium_llm_api_key = ?'); params.push(apiKey.trim()); }
    if (typeof model === 'string') { sets.push('premium_llm_model = ?'); params.push(model.trim()); }
    const effBase = typeof baseUrl === 'string' ? baseUrl.trim() : (current.premium_llm_base_url || '');
    const effKey = (typeof apiKey === 'string' && apiKey.trim()) ? apiKey.trim() : (current.premium_llm_api_key || '');
    const effModel = typeof model === 'string' ? model.trim() : (current.premium_llm_model || '');
    if (enabled && (!effBase || !effKey || !effModel)) {
      return res.status(400).json({ error: 'Para habilitar el premium necesitas base URL, API key y modelo' });
    }
    db.prepare(`UPDATE admin_config SET ${sets.join(', ')} WHERE id = 1`).run(...params);
    const { llmRotator } = await import('./llmRotator.js');
    llmRotator.clearPremiumFatal?.(); // credenciales nuevas: revalidar el premium
    res.json({ success: true, premium: llmRotator.getStatus().premium });
  } catch (error) {
    console.error('[MODULE-GEN premium] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/batch/start — lote automático en background
app.post('/api/admin/module-generator/batch/start', adminMiddleware, (req, res) => {
  try {
    const { moduleTypes = [], sets = 3, extraInstructions = '' } = req.body || {};
    const status = startBatch({ moduleTypes, sets, extraInstructions });
    res.json({ success: true, batch: status });
  } catch (error) {
    if (error.status === 409 || error.status === 400) return res.status(error.status).json({ error: error.message });
    console.error('[MODULE-GEN batch/start] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/module-generator/batch/status
app.get('/api/admin/module-generator/batch/status', adminMiddleware, (req, res) => {
  res.json(getBatchStatus());
});

// POST /api/admin/module-generator/batch/stop
app.post('/api/admin/module-generator/batch/stop', adminMiddleware, (req, res) => {
  res.json(requestStop());
});

// GET /api/admin/module-generator/results — lista para revisión (sin html pesado)
app.get('/api/admin/module-generator/results', adminMiddleware, (req, res) => {
  try {
    const status = String(req.query.status || '');
    const limit = Math.min(100, parseInt(req.query.limit, 10) || 50);
    const rows = status
      ? db.prepare('SELECT id, batch_id, set_index, module_type, style_name, brief_json, critique_score, models_json, attempts, valid, status, created_at FROM module_generator_results WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit)
      : db.prepare('SELECT id, batch_id, set_index, module_type, style_name, brief_json, critique_score, models_json, attempts, valid, status, created_at FROM module_generator_results ORDER BY id DESC LIMIT ?').all(limit);
    res.json({ results: rows.map(deserializeResultRow) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/module-generator/results/:id — con html (preview)
app.get('/api/admin/module-generator/results/:id', adminMiddleware, (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM module_generator_results WHERE id = ?').get(parseInt(req.params.id, 10));
    if (!row) return res.status(404).json({ error: 'Resultado no encontrado' });
    res.json({ result: { ...deserializeResultRow(row), html: row.html } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/results/:id/review — aprobar/rechazar
app.post('/api/admin/module-generator/results/:id/review', adminMiddleware, (req, res) => {
  try {
    const { approve } = req.body || {};
    const id = parseInt(req.params.id, 10);
    const row = db.prepare('SELECT id, status, valid FROM module_generator_results WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Resultado no encontrado' });
    if (row.status === 'imported') return res.status(400).json({ error: 'Resultado ya importado' });
    db.prepare('UPDATE module_generator_results SET status = ? WHERE id = ?').run(approve ? 'approved' : 'rejected', id);
    res.json({ success: true, id, status: approve ? 'approved' : 'rejected' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/module-generator/results/import — importa aprobados (o ids dados)
app.post('/api/admin/module-generator/results/import', adminMiddleware, async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) && req.body.ids.length > 0
      ? req.body.ids.map((x) => parseInt(x, 10))
      : null;
    const rows = ids
      ? db.prepare(`SELECT * FROM module_generator_results WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids)
      : db.prepare("SELECT * FROM module_generator_results WHERE status = 'approved' AND valid = 1").all();
    const importable = rows.filter((r) => r.status !== 'imported' && r.valid === 1);
    if (importable.length === 0) return res.status(400).json({ error: 'Sin resultados aprobados y válidos para importar' });
    const { importGeneratedModules } = await import('./moduleGeneratorService.js');
    const results = importGeneratedModules(importable.map((r) => ({ html: r.html, styleName: r.style_name })), db);
    importable.forEach((r, i) => {
      if (results[i]?.ok) {
        db.prepare('UPDATE module_generator_results SET status = ?, imported_module_id = ? WHERE id = ?').run('imported', results[i].module_id, r.id);
      }
    });
    res.json({ success: results.every((r) => r.ok), imported: results.filter((r) => r.ok).length, results });
  } catch (error) {
    console.error('[MODULE-GEN results/import] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

function deserializeResultRow(row) {
  let brief = null;
  let models = [];
  try { brief = row.brief_json ? JSON.parse(row.brief_json) : null; } catch { brief = null; }
  try { models = row.models_json ? JSON.parse(row.models_json) : []; } catch { models = []; }
  return {
    id: row.id, batchId: row.batch_id, setIndex: row.set_index, moduleType: row.module_type,
    styleName: row.style_name || brief?.brief?.style_name || '',
    concepto: brief?.brief?.concepto || '', refined: !!brief?.refined,
    critiqueScore: row.critique_score, models, attempts: row.attempts,
    valid: !!row.valid, status: row.status, importedModuleId: row.imported_module_id || null,
    createdAt: row.created_at
  };
}

//
// Helpers para construir un archivo .zip sin dependencias externas.
// Implementacion minimal de ZIP/2.0 con deflate ( metodo 8 ) y un unico
// Central Directory al final. CRC32 mediante tabla generada al vuelo.

const crc32Table = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c = crc32Table[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function u16(n) { const b = Buffer.alloc(2); b.writeUInt16LE(n & 0xFFFF, 0); return b; }
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0, 0); return b; }

function buildZip(entries) {
  const localHeaders = [];
  const fileData = [];
  const centralRecords = [];
  let offset = 0;
  for (const { filename, content } of entries) {
    const nameBuf = Buffer.from(filename, 'utf8');
    const contentBuf = Buffer.from(content, 'utf8');
    const crc = crc32(contentBuf);
    const compressed = deflateRawSync(contentBuf);
    const method = 8;
    const localHeader = Buffer.concat([
      u32(0x04034b50),     // Local file header signature
      u16(20),             // Version needed to extract (2.0)
      u16(0x0800),         // General purpose bit flag: UTF-8 name
      u16(method),         // Compression method (deflate)
      u16(0), u16(0),      // Mod time, mod date
      u32(crc),            // CRC-32
      u32(compressed.length),
      u32(contentBuf.length),
      u16(nameBuf.length),
      u16(0)               // Extra field length
    ]);
    localHeaders.push(localHeader);
    fileData.push(compressed);
    centralRecords.push(Buffer.concat([
      u32(0x02014b50),           // Central directory file header signature
      u16(20),                   // Version made by
      u16(20),                   // Version needed to extract
      u16(0x0800),               // General purpose bit flag
      u16(method),               // Compression method
      u16(0), u16(0),            // Mod time, mod date
      u32(crc),
      u32(compressed.length),
      u32(contentBuf.length),
      u16(nameBuf.length),
      u16(0),                    // Extra length
      u16(0),                    // Comment length
      u16(0),                    // Disk number start
      u16(0),                    // Internal attributes
      u32(0),                    // External attributes
      u32(offset)                // Offset of local header
    ]));
    offset += localHeader.length + nameBuf.length + compressed.length;
  }
  // Concatenar archivo: local headers + file data + central directory + EOCD
  let out = Buffer.alloc(0);
  for (let i = 0; i < localHeaders.length; i++) {
    const nameBuf = Buffer.from(entries[i].filename, 'utf8');
    out = Buffer.concat([out, localHeaders[i], nameBuf, fileData[i]]);
  }
  let centralDir = Buffer.alloc(0);
  for (let i = 0; i < centralRecords.length; i++) {
    const nameBuf = Buffer.from(entries[i].filename, 'utf8');
    centralDir = Buffer.concat([centralDir, centralRecords[i], nameBuf]);
  }
  const eocd = Buffer.concat([
    u32(0x06054b50),     // End of central directory signature
    u16(0), u16(0),      // Number of this disk, disk where central directory starts
    u16(entries.length),
    u16(entries.length),
    u32(centralDir.length),
    u32(offset),         // Offset of start of central directory
    u16(0)               // Comment length
  ]);
  return Buffer.concat([out, centralDir, eocd]);
}

// GET /api/admin/catalogo/backup-html.zip — Descarga ZIP con todos los .html
// del storage/historico. No invoca syncHistoricoWithDB ni parsea los HTML,
// por lo que es seguro correrlo aunque el historial este corrupto.
app.get('/api/admin/catalogo/backup-html.zip', adminMiddleware, (req, res) => {
  try {
    if (!existsSync(historicoPath)) {
      return res.status(404).json({ error: 'No existe el directorio storage/historico' });
    }
    const files = readdirSync(historicoPath).filter(f => f.endsWith('.html'));
    if (files.length === 0) {
      return res.status(404).json({ error: 'No hay archivos .html en el historico para respaldar' });
    }
    const entries = [];
    for (const file of files) {
      try {
        const content = readFileSync(join(historicoPath, file), 'utf-8');
        entries.push({ filename: file, content });
      } catch (e) {
        console.error('Error leyendo', file, ':', e.message);
      }
    }
    if (entries.length === 0) {
      return res.status(500).json({ error: 'No se pudo leer ningun archivo .html del historico' });
    }
    const zipBuffer = buildZip(entries);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="historico-backup-${stamp}.zip"`);
    res.setHeader('Content-Length', zipBuffer.length);
    res.send(zipBuffer);
  } catch (error) {
    console.error('Error generando backup ZIP:', error);
    res.status(500).json({ error: 'Error al generar backup ZIP', details: error.message });
  }
});

// GET /api/admin/catalogo/historial/stats — Conteo ligero sin parsear HTML.
// solo cuenta archivos y suma bytes; sirve para mostrar al admin cuanto hay
// que respaldar/borrar sin disparar syncHistoricoWithDB.
app.get('/api/admin/catalogo/historial/stats', adminMiddleware, (req, res) => {
  try {
    if (!existsSync(historicoPath)) {
      return res.json({ count: 0, totalBytes: 0, dbRows: 0 });
    }
    const files = readdirSync(historicoPath).filter(f => f.endsWith('.html'));
    let totalBytes = 0;
    for (const f of files) {
      try { totalBytes += statSync(join(historicoPath, f)).size; } catch (e) {}
    }
    let dbRows = 0;
    try { dbRows = (db.prepare('SELECT COUNT(*) as n FROM catalogo').get()).n; } catch (e) {}
    res.json({ count: files.length, totalBytes, dbRows });
  } catch (error) {
    console.error('Error obteniendo stats del historial:', error);
    res.status(500).json({ error: 'Error al obtener stats', details: error.message });
  }
});

// GET /api/admin/config - Obtener configuración
app.get('/api/admin/config', adminMiddleware, (req, res) => {
  const stmt = db.prepare('SELECT * FROM admin_config WHERE id = 1');
  const config = stmt.get();
  
  if (!config) {
    const insertStmt = db.prepare('INSERT INTO admin_config (id) VALUES (1)');
    insertStmt.run();
    return res.json({
      html_provider: 'openai',
      html_base_url: 'https://api.openai.com/v1',
      html_api_key: '',
      html_model: 'gpt-4o',
      html_google_api_key: '',
      has_google_api_key: false,
      html_google_model: 'gemini-flash-latest',
      image_provider: 'gemini',
      image_model: 'gemini-3.1-flash-image-preview',
      image_api_key: '',
      login_page_url: NO_SESSION_URL,
use_agent_orchestrator: true,
use_rag_templates: true,
      default_font_base: 'Playfair Display',
      default_font_heading: '',
      updated_at: null
    });
  }
  
  // No exponer las API keys al frontend (solo retornar valores vacíos)
  res.json({
    html_provider: config.html_provider || 'openai',
    html_base_url: config.html_base_url || 'https://api.openai.com/v1',
    html_api_key: '', // No exponer
    html_model: config.html_model || 'gpt-4o',
    html_google_api_key: '', // No exponer
    has_google_api_key: !!config.html_google_api_key,
    html_google_model: config.html_google_model || 'gemini-flash-latest',
    image_provider: config.image_provider || 'gemini',
    image_model: config.image_model || 'gemini-3.1-flash-image-preview',
    image_api_key: '', // No exponer
    // Nunca una página de administración: ver noSessionRedirect.js
    login_page_url: destinoSinSesionSeguro(config.login_page_url, getPublicUrl()),
    use_agent_orchestrator: config.use_agent_orchestrator === 1,
    use_rag_templates: config.use_rag_templates === 1,
    default_font_base: config.default_font_base || 'Playfair Display',
    default_font_heading: config.default_font_heading || '',
    updated_at: config.updated_at
  });
});

// ============================================================
// RAG VISUAL — rack de imágenes: config con test de visión,
// biblioteca de referencias, archivo de generaciones y rack público.
// Proceso INDEPENDIENTE del RAG Modular (no lo toca en nada).
// ============================================================

// GET /api/admin/visual-rack/config — configuración (API key enmascarada).
app.get('/api/admin/visual-rack/config', adminMiddleware, (req, res) => {
  try {
    const {
      getVisualConfig, listVisualItems, listGenerations, providerSignature, resolveProviderConfig
    } = visualRack;
    const cfg = getVisualConfig();
    const provider = resolveProviderConfig();
    const items = listVisualItems();
    const generations = listGenerations();
    res.json({
      enabled: cfg.enabled,
      provider: cfg.provider,
      geminiModel: cfg.geminiModel,
      openaiBaseUrl: cfg.openaiBaseUrl,
      openaiModel: cfg.openaiModel,
      hasOpenaiApiKey: !!cfg.openaiApiKey,
      visionVerified: cfg.visionVerified,
      visionMatchesConfig: cfg.visionVerified && cfg.visionSig === providerSignature(provider),
      itemCount: items.length,
      suitableCount: items.filter((i) => i.isActive && i.suitable).length,
      generationCount: generations.length
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/admin/visual-rack/test-model — test de visión con imagen diminuta
// conocida (cuadrado rojo). Guardar exige que este test pase para la config actual.
app.post('/api/admin/visual-rack/test-model', adminMiddleware, async (req, res) => {
  try {
    const { provider, baseUrl, apiKey, model } = req.body || {};
    const result = await visualRack.runVisionTest({ provider, baseUrl, apiKey, model });
    res.json(result);
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

// POST /api/admin/visual-rack/config — guardar config. Exige test de visión
// aprobado para la MISMA firma provider|baseUrl|model|key que se guarda.
app.post('/api/admin/visual-rack/config', adminMiddleware, async (req, res) => {
  try {
    const {
      provider, geminiModel, openaiBaseUrl, openaiApiKey, openaiModel, enabled
    } = req.body || {};

    const cfgNow = visualRack.getVisualConfig();
    const nextProvider = provider === 'openai' ? 'openai' : 'gemini';
    const nextBaseUrl = (openaiBaseUrl ?? (cfgNow.openaiBaseUrl || '')).trim();
    // apiKey vacío = conservar la guardada.
    const nextApiKey = (openaiApiKey && openaiApiKey.trim()) || cfgNow.openaiApiKey;
    const nextOpenaiModel = (openaiModel ?? (cfgNow.openaiModel || '')).trim();
    const nextGeminiModel = (geminiModel ?? (cfgNow.geminiModel || 'gemini-3.8-flash')).trim();

    // Firma de lo que se va a guardar (para verificar el test aprobado).
    const effective = nextProvider === 'openai'
      ? { provider: 'openai', baseUrl: nextBaseUrl, apiKey: nextApiKey, model: nextOpenaiModel }
      : { provider: 'gemini', baseUrl: '', apiKey: cfgNow.googleApiKey, model: nextGeminiModel };
    const sig = visualRack.providerSignature(effective);

    if (enabled === 1) {
      const cfg = visualRack.getVisualConfig();
      if (!(cfg.visionVerified && cfg.visionSig === sig)) {
        return res.status(400).json({ error: 'Debes pasar el test de visión con esta configuración antes de activarla.' });
      }
      const items = visualRack.listVisualItems({ onlyActive: true, onlySuitable: true });
      if (items.length === 0) {
        return res.status(400).json({ error: 'Sube al menos una imagen APTA a la biblioteca RAG Visual antes de activar el método.' });
      }
    }

    db.prepare(`
      UPDATE admin_config SET
        visual_rack_provider = ?,
        visual_rack_gemini_model = ?,
        visual_rack_openai_base_url = ?,
        visual_rack_openai_model = ?,
        visual_rack_openai_api_key = ?,
        visual_rack_enabled = ?
      WHERE id = 1
    `).run(
      nextProvider,
      nextGeminiModel,
      nextBaseUrl,
      nextOpenaiModel,
      nextApiKey || '',
      enabled === 1 ? 1 : 0
    );
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============================================================================
// PROVEEDORES DE IMÁGENES GRATUITOS (alternativa a Nano Banana) — endpoints
// propios del proceso independiente gestionado por freeImageService.
// ============================================================================
app.get('/api/admin/free-images/config', adminMiddleware, (req, res) => {
  try {
    const { getFreeImageConfig, FREE_IMAGE_PROVIDERS } = freeImageService;
    const cfg = getFreeImageConfig();
    res.json({
      provider: cfg.provider,
      agentic: cfg.agentic,
      hasPexelsKey: Boolean(cfg.pexelsKey),
      hasPollinationsToken: Boolean(cfg.pollinationsToken),
      providers: FREE_IMAGE_PROVIDERS
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/admin/free-images/config', adminMiddleware, async (req, res) => {
  try {
    const { provider, pexels_key, pollinations_token, agentic } = req.body || {};
    const result = freeImageService.saveFreeImageConfig({ provider, pexels_key, pollinations_token, agentic });
    res.json({ ok: true, provider: result.provider });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Test en vivo: genera UNA imagen de muestra con el proveedor elegido y
// devuelve data URI + latencia + prompt usado (para el preview del admin).
app.post('/api/admin/free-images/test', adminMiddleware, async (req, res) => {
  try {
    const { provider, keywords, eventType, theme } = req.body || {};
    const row = db.prepare(
      'SELECT html_google_api_key, html_google_model, free_image_pexels_key, free_image_pollinations_token, free_image_agentic FROM admin_config WHERE id = 1'
    ).get() || {};
    const result = await freeImageService.testFreeImageProvider(provider, {
      keywords,
      eventType,
      theme,
      geminiKey: row.html_google_api_key,
      geminiModel: row.html_google_model,
      pexelsKey: row.free_image_pexels_key,
      pollinationsToken: row.free_image_pollinations_token,
      agentic: row.free_image_agentic !== 0
    });
    res.json(result);
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});
// ===== FIN proveedores de imágenes gratuitos =====

// GET /api/admin/visual-rack/items — biblioteca de imágenes de referencia.
app.get('/api/admin/visual-rack/items', adminMiddleware, (req, res) => {
  res.json({ items: visualRack.listVisualItems() });
});

// POST /api/admin/visual-rack/items — subir imagen + análisis IA automático.
app.post('/api/admin/visual-rack/items', adminMiddleware, visualImageUpload.single('imageFile'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Imagen requerida (campo imageFile)' });
    const provider = visualRack.resolveProviderConfig();
    const item = await visualRack.createVisualItem({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      providerCfg: provider
    });
    res.json({ item, analysisSource: item.analysisSource });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PUT /api/admin/visual-rack/items/:id — editar metadatos / activar.
app.put('/api/admin/visual-rack/items/:id', adminMiddleware, (req, res) => {
  const item = visualRack.updateVisualItem(Number(req.params.id), req.body || {});
  if (!item) return res.status(404).json({ error: 'No encontrado' });
  res.json({ item });
});

// DELETE /api/admin/visual-rack/items/:id
app.delete('/api/admin/visual-rack/items/:id', adminMiddleware, (req, res) => {
  res.json({ ok: visualRack.deleteVisualItem(Number(req.params.id)) });
});

// GET /api/admin/visual-rack/generations — archivo de generaciones (manifests).
app.get('/api/admin/visual-rack/generations', adminMiddleware, (req, res) => {
  res.json({ generations: visualRack.listGenerations() });
});

// GET /api/admin/visual-rack/generations/download — ZIP con TODO lo generado
// (módulos HTML sueltos, listos para importar al RAG Modular vía carga masiva).
app.get('/api/admin/visual-rack/generations/download', adminMiddleware, (req, res) => {
  try {
    const entries = visualRack.buildGenerationZipEntries();
    if (entries.length === 0) {
      return res.status(404).json({ error: 'Aún no hay generaciones archivadas' });
    }
    const zipBuffer = buildZip(entries);
    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="rag-visual-generaciones-${Date.now()}.zip"`
    });
    res.send(zipBuffer);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/visual-rack/public — rack público para el cliente (sin datos sensibles).
app.get('/api/visual-rack/public', (req, res) => {
  try {
    const cfg = visualRack.getVisualConfig();
    const ready = cfg.enabled && cfg.visionVerified;
    const items = ready
      ? visualRack.listVisualItems({ onlyActive: true, onlySuitable: true })
          .map((i) => ({ id: i.id, url: i.url, styleName: i.styleName, descripcion: i.descripcion, palette: i.palette }))
      : [];
    res.json({ active: ready, items });
  } catch (e) {
    res.json({ active: false, items: [] });
  }
});

// GET /api/config/public - Obtener configuración pública (sin API keys)
// login_page_url es a dónde se manda a quien no tiene sesión. Se sanea aquí
// SIEMPRE: aunque la base de datos tuviera un valor viejo o restaurado de un
// backup que apunte a /admin, el cliente nunca lo recibe.
app.get('/api/config/public', (req, res) => {
  const stmt = db.prepare('SELECT login_page_url FROM admin_config WHERE id = 1');
  const config = stmt.get();
  
  res.json({
    login_page_url: destinoSinSesionSeguro(config?.login_page_url, getPublicUrl())
  });
});

// GET /api/config/fonts - Tipografía global (Google Fonts) configurada desde el admin.
// Público: solo expone dos nombres de fuente, sin datos sensibles.
app.get('/api/config/fonts', (req, res) => {
  const stmt = db.prepare('SELECT default_font_base, default_font_heading FROM admin_config WHERE id = 1');
  const config = stmt.get();
  
  res.json({
    fontBase: config?.default_font_base || 'Playfair Display',
    fontHeading: config?.default_font_heading || ''
  });
});

// POST /api/theme/fonts - Re-tematiza un HTML ya generado cambiando SOLO la
// tipografía (Google Fonts base/heading). Usa el subsistema Post-RAG Theming,
// que unifica todo font-family a var(--font-base)/var(--font-heading),
// actualiza las variables :root y el <link> de Google Fonts.
// Los colores se reutilizan del propio HTML (:root existente) para que el
// cambio de fuente no altere la paleta actual de la invitación.
app.post('/api/theme/fonts', authMiddleware, async (req, res) => {
  try {
    const { html, fontBase, fontHeading } = req.body || {};

    if (!html || typeof html !== 'string' || html.trim().length < 50) {
      return res.status(400).json({ error: 'html es requerido' });
    }
    if (html.length > 8 * 1024 * 1024) {
      return res.status(413).json({ error: 'HTML demasiado grande' });
    }

    // Validación estricta del nombre de Google Font (mismo patrón que el
    // contrato del subsistema de theming: letras, dígitos, espacios,
    // guiones y apóstrofos).
    const FONT_NAME_RE = /^[A-Za-z0-9 '-]{1,60}$/;
    const base = typeof fontBase === 'string' ? fontBase.trim() : '';
    const heading = typeof fontHeading === 'string' ? fontHeading.trim() : '';
    if (!base || !FONT_NAME_RE.test(base)) {
      return res.status(400).json({ error: 'fontBase inválido' });
    }
    if (heading && !FONT_NAME_RE.test(heading)) {
      return res.status(400).json({ error: 'fontHeading inválido' });
    }

    // Extraer la paleta actual del :root del documento para NO recolorar.
    const extractVar = (name) => {
      const m = html.match(new RegExp(`--${name}\\s*:\\s*([^;}]+)`, 'i'));
      return m ? m[1].trim() : '';
    };
    const COLOR_OK_RE = /^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(?:,\s*[\d.]+\s*)?\))$/;
    const pickColor = (...candidates) => {
      for (const c of candidates) {
        const v = (c || '').trim();
        if (v && COLOR_OK_RE.test(v)) return v;
      }
      return '';
    };

    const themeRequest = {
      colors: {
        primary: pickColor(extractVar('primary-color'), '#1f1f1f'),
        text: pickColor(extractVar('text-color'), '#2f2f2f'),
        accent: pickColor(extractVar('accent-color'), '#b89a63'),
        background: pickColor(extractVar('bg-color'), extractVar('background-color'), '#ffffff')
      },
      font: {
        base,
        ...(heading ? { heading } : {})
      }
    };

    const { applyPostRagTheme } = await import('../theming/apply-theme.js');
    const themed = await applyPostRagTheme(html, themeRequest, {
      push: (e) => console[e.level === 'error' ? 'error' : 'warn'](`[THEME-FONTS] ${e.code}: ${e.message}`)
    });

    console.log(`[THEME-FONTS] ✅ Fuentes aplicadas (base: ${base}${heading ? `, títulos: ${heading}` : ''})`);
    res.json({ html: themed.html, success: true });
  } catch (error) {
    console.error('[THEME-FONTS] ❌ Error:', error.message);
    res.status(500).json({ error: 'No se pudo aplicar la tipografía: ' + error.message });
  }
});

// POST /api/admin/config - Guardar configuración
app.post('/api/admin/config', adminMiddleware, (req, res) => {
  const body = req.body;
  
  console.log('=== BACKEND RECIBE REQUEST ===');
  console.log('Body completo:', JSON.stringify(body));
  console.log('===============================');
  
  // Obtener config actual de la DB
  const currentConfig = db.prepare('SELECT * FROM admin_config WHERE id = 1').get();
  
  // Solo actualizar campos que tienen valores NO VACÍOS en el request
  // Los campos que no vengan o vengan vacíos mantienen el valor actual
const updatedConfig = {
    html_provider: body.html_provider && body.html_provider.trim() !== '' ? body.html_provider : currentConfig.html_provider,
    html_base_url: body.html_base_url && body.html_base_url.trim() !== '' ? body.html_base_url : currentConfig.html_base_url,
    html_api_key: body.html_api_key && body.html_api_key.trim() !== '' ? body.html_api_key : currentConfig.html_api_key,
    html_model: body.html_model && body.html_model.trim() !== '' ? body.html_model : currentConfig.html_model,
    html_google_api_key: body.html_google_api_key && body.html_google_api_key.trim() !== '' ? body.html_google_api_key : currentConfig.html_google_api_key,
    html_google_model: body.html_google_model && body.html_google_model.trim() !== '' ? body.html_google_model : currentConfig.html_google_model,
    image_provider: body.image_provider && body.image_provider.trim() !== '' ? body.image_provider : (currentConfig.image_provider || 'gemini'),
    image_model: body.image_model && body.image_model.trim() !== '' ? body.image_model : currentConfig.image_model,
    image_api_key: body.image_api_key && body.image_api_key.trim() !== '' ? body.image_api_key : currentConfig.image_api_key,
    // Nunca se guarda un destino que lleve a la administración (ver noSessionRedirect.js)
    login_page_url: destinoSinSesionSeguro(
      body.login_page_url !== undefined ? body.login_page_url : currentConfig.login_page_url,
      getPublicUrl()
    ),
    use_agent_orchestrator: body.use_agent_orchestrator !== undefined ? (body.use_agent_orchestrator ? 1 : 0) : (currentConfig.use_agent_orchestrator || 0),
    use_rag_templates: body.use_rag_templates !== undefined ? (body.use_rag_templates ? 1 : 0) : (currentConfig.use_rag_templates !== null ? currentConfig.use_rag_templates : 1),
    // Tipografía global: base no puede quedar vacía; heading SÍ puede ser ''
    // ('' = títulos usan la misma fuente que los textos).
    default_font_base: body.default_font_base !== undefined && body.default_font_base.trim() !== '' ? body.default_font_base : (currentConfig.default_font_base || 'Playfair Display'),
    default_font_heading: body.default_font_heading !== undefined ? body.default_font_heading : (currentConfig.default_font_heading || ''),
  };
  
  console.log('=== CONFIG A GUARDAR ===');
  console.log('html_google_api_key:', updatedConfig.html_google_api_key ? 'MANTIENE VALOR' : 'USA ACTUAL');
  console.log('login_page_url:', updatedConfig.login_page_url);
  console.log('=========================');
  
  const stmt = db.prepare(`
    UPDATE admin_config SET 
      html_provider = ?,
      html_base_url = ?,
      html_api_key = ?,
      html_model = ?,
      html_google_api_key = ?,
      html_google_model = ?,
      image_provider = ?,
      image_model = ?,
      image_api_key = ?,
      login_page_url = ?,
      use_agent_orchestrator = ?,
      use_rag_templates = ?,
      default_font_base = ?,
      default_font_heading = ?,
      updated_at = datetime('now')
    WHERE id = 1
  `);
  
  stmt.run(
    updatedConfig.html_provider,
    updatedConfig.html_base_url,
    updatedConfig.html_api_key,
    updatedConfig.html_model,
    updatedConfig.html_google_api_key,
    updatedConfig.html_google_model,
    updatedConfig.image_provider,
    updatedConfig.image_model,
    updatedConfig.image_api_key,
    updatedConfig.login_page_url,
    updatedConfig.use_agent_orchestrator,
    updatedConfig.use_rag_templates,
    updatedConfig.default_font_base,
    updatedConfig.default_font_heading
  );
  
  // Verificar que se guardó
  const verify = db.prepare('SELECT html_google_api_key FROM admin_config WHERE id = 1').get();
  console.log('=== VERIFICACION EN DB ===');
  console.log('html_google_api_key en DB:', verify.html_google_api_key ? 'GUARDADA' : 'NO GUARDADA');
  console.log('===========================');
  
  res.json({ success: true, message: 'Configuración guardada' });
});

// GET /api/admin/users - Listar todos los usuarios con planes
app.get('/api/admin/users', adminMiddleware, (req, res) => {
  const usersStmt = db.prepare(`
    SELECT 
      u.user_id,
      u.name,
      u.created_at,
      (SELECT COUNT(*) FROM invitations WHERE user_id = u.user_id) as invitations_count
    FROM users u
    ORDER BY u.created_at DESC
  `);

  const plansStmt = db.prepare(`
    SELECT 
      up.purchase_id,
      up.plan_slug,
      up.plan_name,
      up.invites_included,
      up.invites_used,
      up.generation_credits,
      up.generation_used,
      up.iteration_credits,
      up.iteration_used,
      (SELECT COUNT(*) FROM invitations WHERE user_id = up.user_id AND purchase_id = up.purchase_id) as deployed_count
    FROM user_plans up
    WHERE up.user_id = ?
    ORDER BY up.id
  `);

  const users = usersStmt.all().map(user => {
    const plans = plansStmt.all(user.user_id).map(p => {
      const active = db.prepare('SELECT * FROM invitations WHERE user_id = ? AND purchase_id = ? AND is_active = 1 LIMIT 1').get(user.user_id, p.purchase_id)
        || db.prepare('SELECT * FROM invitations WHERE user_id = ? AND purchase_id = ? LIMIT 1').get(user.user_id, p.purchase_id);

      return {
        purchase_id: p.purchase_id,
        plan_slug: p.plan_slug,
        plan_name: p.plan_name,
        invites_included: p.invites_included,
        invites_used: p.invites_used,
        generation_credits: p.generation_credits,
        generation_used: p.generation_used,
        iteration_credits: p.iteration_credits,
        iteration_used: p.iteration_used,
        invites_available: Math.max(0, p.invites_included - p.invites_used),
        generation_available: Math.max(0, p.generation_credits - p.generation_used),
        iteration_available: Math.max(0, p.iteration_credits - p.iteration_used),
        deployed_count: p.deployed_count,
        active_invitation: active ? {
          filename: active.filename,
          slug: active.slug,
          public_url: `${enlacePublico(active.slug)}`,
          event_type: active.event_type,
          event_domain: active.event_domain || null,
          event_date: active.event_date || null,
          event_time: active.event_time || null
        } : null
      };
    });

    return {
      user_id: user.user_id,
      name: user.name,
      invitations_count: user.invitations_count,
      created_at: user.created_at,
      plans
    };
  });

  res.json({ users, total: users.length });
});

// GET /api/admin/backup - Descargar backup completo de la base de datos
app.get('/api/admin/backup', adminMiddleware, (req, res) => {
  try {
    const tables = ['users', 'user_plans', 'invitations', 'plan_config', 'local_users', 'knowledge_base', 'knowledge_base_usage'];
    const backup = {
      version: 1,
      exported_at: new Date().toISOString(),
      data: {}
    };

    for (const table of tables) {
      try {
        const rows = db.prepare(`SELECT * FROM ${table}`).all();
        backup.data[table] = rows;
      } catch (e) {
        backup.data[table] = [];
      }
    }

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(backup);
  } catch (error) {
    console.error('Error creating backup:', error);
    res.status(500).json({ error: 'Error al crear backup' });
  }
});

// POST /api/admin/backup - Restaurar backup (reemplaza todos los datos)
app.post('/api/admin/backup', adminMiddleware, (req, res) => {
  try {
    const backup = req.body;

    if (!backup || !backup.version || !backup.data) {
      return res.status(400).json({ error: 'Formato de backup inválido' });
    }

    const deleteOrder = ['knowledge_base_usage', 'invitations', 'user_plans', 'local_users', 'users', 'plan_config', 'knowledge_base'];
    const insertOrder = ['plan_config', 'knowledge_base', 'users', 'local_users', 'user_plans', 'invitations', 'knowledge_base_usage'];

    db.pragma('foreign_keys = OFF');

    const restore = db.transaction(() => {
      for (const table of deleteOrder) {
        const rows = backup.data[table];
        if (!Array.isArray(rows)) continue;
        db.exec(`DELETE FROM ${table}`);
      }

      for (const table of insertOrder) {
        const rows = backup.data[table];
        if (!Array.isArray(rows) || rows.length === 0) continue;

        const columns = Object.keys(rows[0]);
        const placeholders = columns.map(() => '?').join(', ');
        const insertStmt = db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`);

        for (const row of rows) {
          const values = columns.map(c => row[c] !== undefined ? row[c] : null);
          insertStmt.run(...values);
        }
      }
    });

    try {
      restore();
    } finally {
      db.pragma('foreign_keys = ON');
    }

    res.json({ success: true, message: 'Backup restaurado correctamente' });
  } catch (error) {
    console.error('Error restoring backup:', error);
    res.status(500).json({ error: 'Error al restaurar backup: ' + error.message });
  }
});

// GET /api/admin/plans - Listar configuración de planes
app.get('/api/admin/plans', adminMiddleware, (req, res) => {
  try {
    const plans = db.prepare('SELECT * FROM plan_config ORDER BY created_at ASC').all();
    res.json({ plans });
  } catch (error) {
    console.error('Error fetching plans:', error);
    res.status(500).json({ error: 'Error al obtener planes' });
  }
});

// POST /api/admin/plans - Crear nuevo plan
app.post('/api/admin/plans', adminMiddleware, (req, res) => {
  try {
    const { plan_slug, plan_name, invites_included, generation_credits, iteration_credits, has_rsvp, price } = req.body;

    if (!plan_slug || !plan_name) {
      return res.status(400).json({ error: 'plan_slug y plan_name son requeridos' });
    }

    const existing = db.prepare('SELECT plan_slug FROM plan_config WHERE plan_slug = ?').get(plan_slug);
    if (existing) {
      return res.status(409).json({ error: 'Ya existe un plan con ese slug' });
    }

    // Precio y datos en la web (campo adicional): si no vienen, se llenan con
    // lo que dice el sitio de precios para ese plan.
    const leidos = leerDatosWeb(req.body, plan_slug, null);
    if (leidos.error) return res.status(400).json({ error: leidos.error });
    const web = leidos.valores;

    db.prepare(`
      INSERT INTO plan_config (plan_slug, plan_name, invites_included, generation_credits, iteration_credits, has_rsvp, price,
        precio_web, invitaciones_web, extra_invitaciones, extra_precio, disenos_ia, cambios_diseno)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      plan_slug,
      plan_name,
      invites_included ?? 1,
      generation_credits ?? 5,
      iteration_credits ?? 10,
      has_rsvp ?? 0,
      price === '' || price === null || price === undefined ? null : Number(price),
      web.precio_web, web.invitaciones_web, web.extra_invitaciones, web.extra_precio, web.disenos_ia, web.cambios_diseno
    );

    const plan = db.prepare('SELECT * FROM plan_config WHERE plan_slug = ?').get(plan_slug);
    res.status(201).json({ plan });
  } catch (error) {
    console.error('Error creating plan:', error);
    res.status(500).json({ error: 'Error al crear plan' });
  }
});

// PUT /api/admin/plans/:slug - Actualizar plan
app.put('/api/admin/plans/:slug', adminMiddleware, (req, res) => {
  try {
    const { slug } = req.params;
    const { plan_name, invites_included, generation_credits, iteration_credits, has_rsvp, price } = req.body;

    const existing = db.prepare('SELECT plan_slug FROM plan_config WHERE plan_slug = ?').get(slug);
    if (!existing) {
      return res.status(404).json({ error: 'Plan no encontrado' });
    }

    const updates = [];
    const values = [];

    if (plan_name !== undefined) { updates.push('plan_name = ?'); values.push(plan_name); }
    if (invites_included !== undefined) { updates.push('invites_included = ?'); values.push(invites_included); }
    if (generation_credits !== undefined) { updates.push('generation_credits = ?'); values.push(generation_credits); }
    if (iteration_credits !== undefined) { updates.push('iteration_credits = ?'); values.push(iteration_credits); }
    if (has_rsvp !== undefined) { updates.push('has_rsvp = ?'); values.push(has_rsvp ? 1 : 0); }
    if (price !== undefined) { updates.push('price = ?'); values.push(price === '' || price === null ? null : Number(price)); }
    // Precio y datos en la web (campo adicional): solo si vienen en la petición.
    if (traeDatosWeb(req.body)) {
      const leidos = leerDatosWeb(req.body, slug, db.prepare('SELECT * FROM plan_config WHERE plan_slug = ?').get(slug));
      if (leidos.error) return res.status(400).json({ error: leidos.error });
      for (const [campo, valor] of Object.entries(leidos.valores)) { updates.push(`${campo} = ?`); values.push(valor); }
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No hay campos para actualizar' });
    }

    values.push(slug);
    db.prepare(`UPDATE plan_config SET ${updates.join(', ')} WHERE plan_slug = ?`).run(...values);

    const plan = db.prepare('SELECT * FROM plan_config WHERE plan_slug = ?').get(slug);
    res.json({ plan });
  } catch (error) {
    console.error('Error updating plan:', error);
    res.status(500).json({ error: 'Error al actualizar plan' });
  }
});

// DELETE /api/admin/plans/:slug - Eliminar plan
app.delete('/api/admin/plans/:slug', adminMiddleware, (req, res) => {
  try {
    const { slug } = req.params;

    const existing = db.prepare('SELECT plan_slug FROM plan_config WHERE plan_slug = ?').get(slug);
    if (!existing) {
      return res.status(404).json({ error: 'Plan no encontrado' });
    }

    const activeUsers = db.prepare('SELECT COUNT(*) as count FROM user_plans WHERE plan_slug = ?').get(slug);
    if (activeUsers.count > 0) {
      return res.status(409).json({ error: `No se puede eliminar: ${activeUsers.count} usuario(s) tienen este plan activo` });
    }

    db.prepare('DELETE FROM plan_config WHERE plan_slug = ?').run(slug);
    res.json({ success: true, message: 'Plan eliminado correctamente' });
  } catch (error) {
    console.error('Error deleting plan:', error);
    res.status(500).json({ error: 'Error al eliminar plan' });
  }
});

// GET /api/admin/plans/backup - Descargar backup de plan_config
app.get('/api/admin/plans/backup', adminMiddleware, (req, res) => {
  try {
    const plans = db.prepare('SELECT * FROM plan_config ORDER BY created_at ASC').all();
    const backup = {
      version: 1,
      exported_at: new Date().toISOString(),
      data: { plan_config: plans }
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="plans-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(backup);
  } catch (error) {
    console.error('Error creating plans backup:', error);
    res.status(500).json({ error: 'Error al crear backup de planes' });
  }
});

// POST /api/admin/plans/backup - Importar backup de plan_config (sobrescribe existentes)
app.post('/api/admin/plans/backup', adminMiddleware, (req, res) => {
  try {
    const backup = req.body;

    if (!backup || !backup.version || !backup.data || !Array.isArray(backup.data.plan_config)) {
      return res.status(400).json({ error: 'Formato de backup de planes inválido' });
    }

    const plans = backup.data.plan_config;
    if (plans.length === 0) {
      return res.status(400).json({ error: 'El backup no contiene planes' });
    }

    const requiredCols = ['plan_slug', 'plan_name'];
    for (const plan of plans) {
      if (!plan.plan_slug || !plan.plan_name) {
        return res.status(400).json({ error: 'Cada plan debe tener plan_slug y plan_name' });
      }
    }

    const replace = db.transaction(() => {
      db.exec('DELETE FROM plan_config');

      // Solo las columnas que existen en la tabla: una copia vieja no trae las
      // del precio en la web, y un archivo mal hecho no puede traer otras.
      const deLaTabla = db.prepare('PRAGMA table_info(plan_config)').all().map((c) => c.name);
      const columns = [...new Set(plans.flatMap((p) => Object.keys(p)))].filter((c) => deLaTabla.includes(c));
      const placeholders = columns.map(() => '?').join(', ');
      const insertStmt = db.prepare(`INSERT INTO plan_config (${columns.join(', ')}) VALUES (${placeholders})`);

      for (const plan of plans) {
        const values = columns.map(c => plan[c] !== undefined ? plan[c] : null);
        insertStmt.run(...values);
      }
    });

    replace();
    // Una copia de antes del campo "precio en la web" lo trae vacío: se llena
    // con lo que dice el sitio de precios, para que los planes no desaparezcan de la web.
    const llenados = llenarDatosWeb(db);

    const updatedPlans = db.prepare('SELECT * FROM plan_config ORDER BY created_at ASC').all();
    res.json({
      success: true,
      message: `Se importaron ${plans.length} plan(es) correctamente${llenados ? `. La copia no traía el precio en la web de ${llenados} plan(es): se pusieron los valores de origen, revísalos en "Precio y datos en la web"` : ''}`,
      plans: updatedPlans
    });
  } catch (error) {
    console.error('Error restoring plans backup:', error);
    res.status(500).json({ error: 'Error al importar backup de planes: ' + error.message });
  }
});

// ==================== ADMIN: GESTIÓN DE PLANES POR USUARIO ====================

// POST /api/admin/users/:id/plans — Crear/asignar un plan a un usuario
app.post('/api/admin/users/:id/plans', adminMiddleware, (req, res) => {
  try {
    const userId = String(req.params.id);
    const { purchase_id, plan_slug, generation_credits, iteration_credits, invites_included } = req.body || {};
    if (!plan_slug) return res.status(400).json({ error: 'plan_slug es requerido' });
    const user = db.prepare('SELECT user_id FROM users WHERE user_id = ?').get(userId);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
    const pid = purchase_id || Date.now(); // ID único si no viene de checkout
    const existing = db.prepare('SELECT id FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(userId, pid);
    if (existing) return res.status(409).json({ error: 'Ya existe un plan con ese purchase_id para este usuario' });
    // El formulario puede mandar el código con que el generador nombraba el
    // plan ("catalogo") aunque en la lista esté con el de Laravel ("catalog"):
    // se guarda con el de la lista.
    const resuelto = resolverPlan({ metadata: { plan_slug } });
    const slugFinal = resuelto.config ? resuelto.slug : plan_slug;
    const pc = resuelto.config || {};
    db.prepare(`INSERT INTO user_plans (user_id, purchase_id, plan_slug, plan_name, invites_included, invites_used, generation_credits, generation_used, iteration_credits, iteration_used, last_synced_at)
      VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, 0, datetime('now'))`).run(
      userId, pid, slugFinal, pc.plan_name || slugFinal,
      invites_included ?? pc.invites_included ?? 1,
      generation_credits ?? pc.generation_credits ?? 0,
      iteration_credits ?? pc.iteration_credits ?? 0
    );
    const plan = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(userId, pid);
    res.status(201).json({ success: true, plan });
  } catch (error) {
    console.error('Error creando plan para usuario:', error);
    res.status(500).json({ error: 'Error al crear plan' });
  }
});

// PUT /api/admin/users/:id/plans/:purchaseId — Editar créditos de un plan
app.put('/api/admin/users/:id/plans/:purchaseId', adminMiddleware, (req, res) => {
  try {
    const userId = String(req.params.id);
    const purchaseId = parseInt(req.params.purchaseId, 10);
    const { generation_credits, generation_used, iteration_credits, iteration_used, invites_included, invites_used, plan_slug, plan_name } = req.body || {};
    const updates = []; const values = [];
    if (generation_credits !== undefined) { updates.push('generation_credits = ?'); values.push(generation_credits); }
    if (generation_used !== undefined) { updates.push('generation_used = ?'); values.push(generation_used); }
    if (iteration_credits !== undefined) { updates.push('iteration_credits = ?'); values.push(iteration_credits); }
    if (iteration_used !== undefined) { updates.push('iteration_used = ?'); values.push(iteration_used); }
    if (invites_included !== undefined) { updates.push('invites_included = ?'); values.push(invites_included); }
    if (invites_used !== undefined) { updates.push('invites_used = ?'); values.push(invites_used); }
    if (plan_slug !== undefined) { updates.push('plan_slug = ?'); values.push(plan_slug); }
    if (plan_name !== undefined) { updates.push('plan_name = ?'); values.push(plan_name); }
    if (!updates.length) return res.status(400).json({ error: 'Sin campos para actualizar' });
    values.push(userId, purchaseId);
    const r = db.prepare(`UPDATE user_plans SET ${updates.join(', ')} WHERE user_id = ? AND purchase_id = ?`).run(...values);
    if (r.changes === 0) return res.status(404).json({ error: 'Plan no encontrado' });
    const plan = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(userId, purchaseId);
    res.json({ success: true, plan });
  } catch (error) {
    console.error('Error actualizando plan:', error);
    res.status(500).json({ error: 'Error al actualizar plan' });
  }
});

// DELETE /api/admin/users/:id/plans/:purchaseId — Eliminar un plan de un usuario
app.delete('/api/admin/users/:id/plans/:purchaseId', adminMiddleware, (req, res) => {
  try {
    const userId = String(req.params.id);
    const purchaseId = parseInt(req.params.purchaseId, 10);
    const r = db.prepare('DELETE FROM user_plans WHERE user_id = ? AND purchase_id = ?').run(userId, purchaseId);
    if (r.changes === 0) return res.status(404).json({ error: 'Plan no encontrado' });
    res.json({ success: true });
  } catch (error) {
    console.error('Error eliminando plan:', error);
    res.status(500).json({ error: 'Error al eliminar plan' });
  }
});

// PUT /api/admin/users/:id - Actualizar usuario
// DELETE /api/admin/users/:id — Borra un usuario, sus planes, sus invitaciones
// y su carpeta de archivos. (Los usuarios se crean solos cuando entran desde
// Laravel, así que si vuelve a entrar se crea de nuevo, ya sin planes.)
app.delete('/api/admin/users/:id', adminMiddleware, (req, res) => {
  const { id } = req.params;
  if (!/^\d+$/.test(id)) {
    return res.status(400).json({ error: 'Identificador de usuario inválido' });
  }
  try {
    // Primero lo que depende del usuario, y al final el usuario.
    const borrado = {
      invitaciones: db.prepare('DELETE FROM invitations WHERE user_id = ?').run(id).changes,
      planes: db.prepare('DELETE FROM user_plans WHERE user_id = ?').run(id).changes,
      usuario: db.prepare('DELETE FROM users WHERE user_id = ?').run(id).changes
    };
    try { db.prepare('DELETE FROM local_sso_codes WHERE user_id = ?').run(id); } catch { /* la tabla puede no existir */ }
    const carpeta = join(storagePath, id);
    if (existsSync(carpeta)) rmSync(carpeta, { recursive: true, force: true });
    console.log(`🗑️ Usuario ${id} eliminado desde el admin:`, JSON.stringify(borrado));
    res.json({ success: true, ...borrado });
  } catch (error) {
    console.error('Error al eliminar usuario:', error.message);
    res.status(500).json({ error: 'No se pudo eliminar el usuario' });
  }
});

app.put('/api/admin/users/:id', adminMiddleware, (req, res) => {
  const { id } = req.params;
  const { iteration_credits, max_invitations, generation_credits, max_generation_credits } = req.body;
  
  const updates = [];
  const values = [];
  
  if (iteration_credits !== undefined) {
    updates.push('iteration_credits = ?');
    values.push(iteration_credits);
  }
  
  if (max_invitations !== undefined) {
    updates.push('max_invitations = ?');
    values.push(max_invitations);
  }
  
  if (generation_credits !== undefined) {
    updates.push('generation_credits = ?');
    values.push(generation_credits);
  }
  
  if (max_generation_credits !== undefined) {
    updates.push('max_generation_credits = ?');
    values.push(max_generation_credits);
  }
  
  if (updates.length === 0) {
    return res.status(400).json({ error: 'No hay campos para actualizar' });
  }
  
  values.push(id);
  
  const stmt = db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE user_id = ?`);
  stmt.run(...values);
  
  const updatedUser = db.prepare('SELECT * FROM users WHERE user_id = ?').get(id);
  
  res.json({ success: true, user: updatedUser });
});

// GET /api/admin/invitations - Listar todas las invitaciones
app.get('/api/admin/invitations', adminMiddleware, (req, res) => {
  const { starred } = req.query;
  
  let query = `
    SELECT 
      i.id,
      i.user_id,
      i.filename,
      i.slug,
      i.event_type,
      i.starred,
      i.created_at,
      u.user_id as owner_id
    FROM invitations i
    LEFT JOIN users u ON i.user_id = u.user_id
  `;
  
  if (starred === 'true') {
    query += ' WHERE i.starred = 1';
  }
  
  query += ' ORDER BY i.created_at DESC';
  
  const stmt = db.prepare(query);
  const invitations = stmt.all().map(inv => ({
    id: inv.id.toString(),
    user_id: inv.user_id,
    filename: inv.filename,
    slug: inv.slug,
    publicUrl: `${enlacePublico(inv.slug)}`,
    event_type: inv.event_type,
    starred: inv.starred === 1,
    created_at: inv.created_at,
    size: 0
  }));
  
  res.json({ invitations, total: invitations.length });
});

// POST /api/admin/invitations/:userId/:filename/star - Marcar invitación
app.post('/api/admin/invitations/:userId/:filename/star', adminMiddleware, (req, res) => {
  const { userId, filename } = req.params;
  if (!isSafeId(userId) || !isSafeFilename(filename)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }
  
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO invitations (user_id, filename, slug, event_type, starred, created_at)
    SELECT user_id, filename, slug, event_type, 1, created_at
    FROM invitations 
    WHERE user_id = ? AND filename = ?
  `);
  
  stmt.run(userId, filename);
  
  res.json({ success: true });
});

// DELETE /api/admin/invitations/:userId/:filename/star - Quitar marca
app.delete('/api/admin/invitations/:userId/:filename/star', adminMiddleware, (req, res) => {
  const { userId, filename } = req.params;
  if (!isSafeId(userId) || !isSafeFilename(filename)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }
  
  const stmt = db.prepare(`
    UPDATE invitations SET starred = 0 WHERE user_id = ? AND filename = ?
  `);
  
  stmt.run(userId, filename);
  
  res.json({ success: true });
});

// DELETE /api/admin/invitations/:userId/:filename - Eliminar invitación
app.delete('/api/admin/invitations/:userId/:filename', adminMiddleware, (req, res) => {
  const { userId, filename } = req.params;
  if (!isSafeId(userId) || !isSafeFilename(filename)) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }
  
  // Eliminar archivo
  const filePath = join(storagePath, userId, filename);
  if (existsSync(filePath)) {
    unlinkSync(filePath);
  }
  
  // Eliminar de DB
  const stmt = db.prepare('DELETE FROM invitations WHERE user_id = ? AND filename = ?');
  stmt.run(userId, filename);
  
  res.json({ success: true });
});

// ==================== FIN ADMIN ENDPOINTS ====================

// ==================== ADMIN AUTH ENDPOINTS ====================

// POST /api/admin/login - Login de administrador
app.post('/api/admin/login', rateLimit({ key: 'admin-login', windowMs: 15 * 60 * 1000, max: 10 }), (req, res) => {
  const { email, password } = req.body;
  
  if (!email || !password) {
    return res.status(400).json({ error: 'Email y contraseña requeridos' });
  }
  
  // Contraseñas con scrypt + sal. Los hashes SHA-256 antiguos se aceptan una vez
  // y se actualizan al formato nuevo en el mismo inicio de sesión.
  const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(String(email));
  const check = admin ? verifyPassword(password, admin.password_hash) : { ok: false };
  
  if (!admin || !check.ok) {
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }
  if (check.needsUpgrade) {
    db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hashPassword(password), admin.id);
  }
  
  // Token de sesión aleatorio (256 bits); antes era sha256(id + hora), adivinable.
  const token = randomToken(32);
  
  // Guardar sesión en la tabla (calcular fecha de expiración en JavaScript)
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const insertSession = db.prepare('INSERT INTO admin_sessions (admin_id, token, expires_at) VALUES (?, ?, ?)');
  insertSession.run(admin.id, token, expiresAt);
  
  res.json({
    success: true,
    token,
    admin: {
      id: admin.id,
      email: admin.email,
      name: admin.name
    }
  });
});

// GET /api/admin/me - Verificar sesión de admin
app.get('/api/admin/me', (req, res) => {
  const authHeader = req.headers.authorization;
  
  if (!authHeader) {
    return res.status(401).json({ error: 'No autenticado' });
  }
  
  const token = authHeader.replace('Bearer ', '');
  
  // Verificar token en sesiones
  const sessionStmt = db.prepare('SELECT admin_id FROM admin_sessions WHERE token = ? AND expires_at > ?');
  const session = sessionStmt.get(token, new Date().toISOString());
  
  if (!session) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
  
  // Obtener datos del admin
  const adminStmt = db.prepare('SELECT id, email, name FROM admins WHERE id = ?');
  const admin = adminStmt.get(session.admin_id);
  
  if (!admin) {
    return res.status(401).json({ error: 'Admin no encontrado' });
  }
  
  res.json({
    id: admin.id,
    email: admin.email,
    name: admin.name
  });
});

// ==================== FIN ADMIN AUTH ENDPOINTS ====================

// POST /api/admin/sync-users - Sincronizar usuarios desde API Laravel
app.post('/api/admin/sync-users', adminMiddleware, async (req, res) => {
  try {
    // Intentar obtener usuarios de la API Laravel usando el token del usuario logueado
    let users = [];
    let syncedCount = 0;
    
    if (req.token) {
      try {
        const response = await fetchNoSSL(`${API_BASE_URL}/users`, {
          headers: {
            'Accept': 'application/json',
            'Authorization': `Bearer ${req.token}`
          }
        });
        
        if (response.ok) {
          const apiUsers = await response.json();
          users = Array.isArray(apiUsers) ? apiUsers : (apiUsers.data || []);
          
          // Sincronizar usuarios con nombres
          for (const apiUser of users) {
            const userId = apiUser.id.toString();
            const existingStmt = db.prepare('SELECT user_id FROM users WHERE user_id = ?');
            const existing = existingStmt.get(userId);
            
            if (existing) {
              // Actualizar nombre si existe
              if (apiUser.name) {
                const updateStmt = db.prepare('UPDATE users SET name = ? WHERE user_id = ?');
                updateStmt.run(apiUser.name, userId);
              }
            } else {
              // Crear usuario con valores por defecto
              const insertStmt = db.prepare(
                'INSERT INTO users (user_id, name, invitations_count, iteration_credits, max_invitations, max_iteration_credits) VALUES (?, ?, ?, ?, ?, ?)'
              );
              insertStmt.run(userId, apiUser.name || null, 0, 10, 20, 10);
              syncedCount++;
            }
          }
        }
      } catch (e) {
        console.log('No se pudo obtener usuarios de API Laravel:', e.message);
      }
    }
    
    // Devolver usuarios de la DB local
    const stmt = db.prepare('SELECT * FROM users ORDER BY created_at DESC');
    const dbUsers = stmt.all();
    
    res.json({ 
      success: true, 
      message: syncedCount > 0 ? `${syncedCount} usuarios sincronizados desde Laravel` : `${dbUsers.length} usuarios en base local`,
      total: dbUsers.length,
      source: 'local'
    });
  } catch (error) {
    console.error('Error sincronizando usuarios:', error);
    res.status(500).json({ error: 'Error al sincronizar usuarios' });
  }
});

// Rutas de depuración: apagadas salvo ENABLE_DEBUG_ROUTES=true, y aun así solo para admins.
const debugGate = (req, res, next) => {
  if (process.env.ENABLE_DEBUG_ROUTES !== 'true') return res.status(404).json({ error: 'No encontrado' });
  return adminMiddleware(req, res, next);
};

// DEBUG: Ver códigos SSO generados (sin tokens de acceso)
app.get('/api/debug/sso-codes', debugGate, (req, res) => {
  const codes = db.prepare('SELECT id, user_id, purpose, expires_at, created_at FROM local_sso_codes ORDER BY created_at DESC LIMIT 20').all();
  res.json({ codes, total: codes.length });
});

// DEBUG: Endpoint para probar token directamente
// ✅ ✅ ✅ ENDPOINT PRINCIPAL DE SSO QUE LARAVEL LLAMA DIRECTAMENTE
// ESTE ERA EL PROBLEMA QUE NADIE HABIA VISTO
app.get('/sso/consume', async (req, res) => {
  console.log('\n\n==================================================');
  console.log('📨 USUARIO LLEGA DESDE LARAVEL A /sso/consume');
  console.log('   Código SSO recibido');
  console.log('==================================================');

  const code = req.query.code;
  
  if (!code) {
    console.log('❌ NO HAY CÓDIGO EN LA URL');
    return res.redirect('/?error=missing_code');
  }

  try {
    // ✅ PASO 1: CONSUMIR EL CÓDIGO CONTRA LARAVEL
    console.log('🔍 Paso 1: Consumiendo código SSO con Laravel...');
    
    const response = await fetchNoSSL(`${API_BASE_URL}/consume-token`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({ code })
    });

    console.log(`📡 Respuesta Laravel: ${response.status}`);

    if (response.ok) {
      const data = await response.json();
      console.log('✅ Paso 1 completado: Código válido, token obtenido');
      

      // ✅ PASO 2: OBTENER DATOS DEL USUARIO DE LARAVEL
      console.log('🔍 Paso 2: Obteniendo datos del usuario...');
      const userResponse = await fetchNoSSL(`${API_BASE_URL}/user`, {
        headers: {
          'Accept': 'application/json',
          'Authorization': `Bearer ${data.token}`
        }
      });

      if (userResponse.ok) {
        const user = await userResponse.json();
        console.log('✅ Paso 2 completado: Usuario obtenido');
        console.log(`   ID: ${user.id}`);
        console.log(`   Nombre: ${user.name}`);
        console.log(`   Email: ${maskEmail(user.email)}`);

        // ✅ PASO 3: CREAR USUARIO EN NUESTRA BASE DE DATOS
        console.log('🔍 Paso 3: Creando/actualizando usuario en DB local...');
        ensureUserInDB({
          id: user.id.toString(),
          name: user.name
        });
        console.log('✅ Paso 3 completado: Usuario creado/actualizado');

        // ✅ PASO 4: SINCRONIZAR PLANES DEL USUARIO
        console.log('🔍 Paso 4: Sincronizando planes...');
        await syncUserPlansFromBilling(user.id.toString(), data.token);
        console.log('✅ Paso 4 completado: Planes sincronizados');

        // ✅ PASO 5: GENERAR TOKEN INTERNO Y GUARDAR EN COOKIE
        console.log('🔍 Paso 5: Generando token interno y guardando en cookie...');
        const internalToken = generateInternalToken(user.id.toString());
        res.cookie('auth_token', internalToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          maxAge: TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
        });
        console.log('✅ Paso 5 completado: Token interno guardado en cookie');
      } else {
        console.log('❌ No se pudieron obtener datos del usuario de Laravel');
      }

      console.log('\n✅ TODO EL FLUJO COMPLETADO EXITOSAMENTE');
      console.log('✅ REDIRIGIENDO AL DASHBOARD');
      console.log('==================================================\n');
      return res.redirect('/');
    }

    console.log('❌ Código inválido o expirado');
    return res.redirect('/?error=invalid_code');

  } catch (error) {
    console.log(`❌ ERROR EN FLUJO SSO: ${error.message}`);
    console.log(error.stack);
    return res.redirect('/?error=server_error');
  }
});

// ✅ Fin del endpoint principal de SSO

// 📋 SISTEMA DE LOGS EN MEMORIA PARA DEBUG
const serverLogs = [];
const MAX_LOGS = 200;

// Guardar todos los console.log
const originalConsoleLog = console.log;
console.log = (...args) => {
  const timestamp = new Date().toISOString();
  serverLogs.unshift({
    time: timestamp,
    message: args.join(' ')
  });
  
  if (serverLogs.length > MAX_LOGS) {
    serverLogs.pop();
  }
  
  originalConsoleLog.apply(console, args);
};

// Endpoint para ver logs en JSON
app.get('/api/debug/logs', debugGate, (req, res) => {
  res.json({ logs: serverLogs, total: serverLogs.length });
});

// Endpoint para ver logs en HTML legible
app.get('/api/debug/logs/html', debugGate, (req, res) => {
  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Logs del Servidor</title>
      <meta charset="utf-8">
      <style>
        body { font-family: monospace; background: #1a1a1a; color: #fff; padding: 20px; }
        .log { margin: 5px 0; padding: 5px; border-bottom: 1px solid #333; }
        .time { color: #888; margin-right: 10px; }
        .success { color: #4ade80; }
        .error { color: #f87171; }
        .info { color: #60a5fa; }
      </style>
    </head>
    <body>
      <h1>Logs del Servidor</h1>
      <h3>Total: ${serverLogs.length} logs</h3>
      <button onclick="location.reload()">Actualizar</button>
      <hr>
  `;

  for (const log of serverLogs) {
    let className = '';
    if (log.message.includes('✅')) className = 'success';
    if (log.message.includes('❌') || log.message.includes('ERROR')) className = 'error';
    if (log.message.includes('🔍') || log.message.includes('📡')) className = 'info';
    
    html += `<div class="log ${className}"><span class="time">${log.time}</span> ${log.message}</div>`;
  }

  html += `
    </body>
    </html>
  `;
  
  res.setHeader('Content-Type', 'text/html');
  res.send(html);
});

// La antigua página de acceso de prueba ("/test") ya no existe: quien la tenga
// guardada va al sitio de Laravel, donde está el acceso de usuarios.
app.get(['/test', '/test/*'], (req, res) => {
  res.redirect(302, LOGOUT_URL);
});

if (process.env.NODE_ENV === 'production') {
  // El sitio se usa por HTTPS: se le pide al navegador recordarlo un año,
  // también para los subdominios (todos los públicos redirigen a HTTPS).
  app.use((req, res, next) => {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  // Recursos externos de las páginas del catálogo (CSS y JS, sin inline).
  app.get('/catalogo.css', async (req, res) => {
    try {
      const { CSS_PUBLICO } = await import('./ssr/assets.js');
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(CSS_PUBLICO);
    } catch (error) {
      console.error('Error sirviendo catalogo.css:', error);
      res.status(500).send('');
    }
  });
  app.get('/catalogo.js', async (req, res) => {
    try {
      const { scriptChrome } = await import('./ssr/brand.js');
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(scriptChrome());
    } catch (error) {
      console.error('Error sirviendo catalogo.js:', error);
      res.status(500).send('');
    }
  });
  // La inicio ("/") es la herramienta, no una página para Google: se marca para
  // que no se indexe. Sin esta ruta la servía express.static, sin la marca.
  app.get('/', (req, res) => {
    res.setHeader('X-Robots-Tag', 'noindex');
    res.sendFile(path.join(__dirname, '..', 'dist', 'index.html'));
  });
  app.use(express.static(path.join(__dirname, '..', 'dist')));
  // Las imágenes para compartir (/storage/og) se sirven más arriba, con caché
  // larga y 404 real si el archivo no existe: sin eso el catch-all servía
  // index.html con status 200 (soft-404) y WhatsApp veía "og:image roto".
  // NUNCA se usa el .html del histórico como imagen (bug anterior).
  // Fuentes self-hosted de las páginas SSR (Playfair Display e Inter, las de la marca)
  app.use('/fonts', express.static(join(__dirname, 'ssr', 'fonts'), { maxAge: '30d', immutable: true }));

  // GET /sitemap.xml — sitemap dinámico con las páginas públicas del catálogo
  app.get('/sitemap.xml', async (req, res) => {
    try {
      const publicUrl = getPublicUrl();
      const { rutaEnDe, ultimaModificacion } = await import('./ssr/product-page.js');
      const { CARPETA_EN } = await import('./ssr/brand.js');
      const rows = db.prepare('SELECT * FROM catalogo WHERE starred = 1 AND slug IS NOT NULL AND slug != ? ORDER BY created_at DESC').all('');
      // Cada página existe en los dos idiomas y declara la otra (x-default =
      // español, la base) — formato multilingüe de sitemaps para que Google
      // asocie ambas versiones. Los códigos son los mismos que declaran las
      // páginas (es-MX, en-US). `en` vacío: todavía no hay versión en inglés.
      const alternatesDe = (es, en) => (en
        ? [
          { hreflang: 'es-MX', href: es },
          { hreflang: 'en-US', href: en },
          { hreflang: 'x-default', href: es }
        ]
        : [{ hreflang: 'es-MX', href: es }, { hreflang: 'x-default', href: es }]);
      const pagina = (loc, es, en, extra) => ({ loc, alternates: alternatesDe(es, en), ...extra });
      // La carpeta en inglés de cada evento ("xv-anos" → "quinceanera").
      const carpetaEn = (k) => CARPETA_EN[k] || k;
      // La inicio (/) es la herramienta y no se indexa: no va en el sitemap.
      const urls = [
        pagina(`${publicUrl}/catalogo/`, `${publicUrl}/catalogo/`, `${publicUrl}/en/catalogo/`, { changefreq: 'daily', priority: '0.9' }),
        pagina(`${publicUrl}/en/catalogo/`, `${publicUrl}/catalogo/`, `${publicUrl}/en/catalogo/`, { changefreq: 'daily', priority: '0.8' })
      ];
      // Una entrada por carpeta de evento con su última actualización (la del
      // diseño corregido más recientemente). lastmod válido W3C: solo fecha.
      const porEvento = new Map();
      rows.forEach((r) => {
        const k = String(r.slug).split('/')[0];
        const lastmod = ultimaModificacion(r);
        if (k && lastmod > (porEvento.get(k) || '')) porEvento.set(k, lastmod);
      });
      porEvento.forEach((lastmod, k) => {
        const es = `${publicUrl}/catalogo/${k}/`;
        const en = `${publicUrl}/en/catalogo/${carpetaEn(k)}/`;
        urls.push(pagina(es, es, en, { lastmod, changefreq: 'weekly', priority: '0.8' }));
        urls.push(pagina(en, es, en, { lastmod, changefreq: 'weekly', priority: '0.7' }));
      });
      rows.forEach((r) => {
        const es = `${publicUrl}/catalogo/${r.slug}`;
        // La dirección en inglés lleva la carpeta (y el nombre, si lo tiene) en inglés.
        const en = `${publicUrl}${rutaEnDe(r, `/catalogo/${r.slug}`)}`;
        const lastmod = ultimaModificacion(r);
        // Sin página en inglés todavía, la española no declara esa versión.
        urls.push(pagina(es, es, r.product_page_en ? en : '', { lastmod, changefreq: 'weekly', priority: '0.8' }));
        // La versión en inglés del diseño entra al sitemap cuando existe:
        // sin ella, esa dirección no se indexa como página en inglés.
        if (r.product_page_en) urls.push(pagina(en, es, en, { lastmod, changefreq: 'weekly', priority: '0.7' }));
      });
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.map((u) => `  <url>\n    <loc>${u.loc}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ''}${(u.alternates || []).map((a) => `\n    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${a.href}"/>`).join('')}\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n')}\n</urlset>`;
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.send(xml);
    } catch (error) {
      console.error('Error generando sitemap.xml:', error);
      res.status(500).send('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>');
    }
  });

  // GET /robots.txt — dinámico (si dist/ trae uno propio, el estático gana)
  app.get('/robots.txt', (req, res) => {
    const publicUrl = getPublicUrl();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(`User-agent: *\nAllow: /\n\nSitemap: ${publicUrl}/sitemap.xml\n`);
  });

  // Content-Security-Policy de las páginas del catálogo: sin scripts ni
  // estilos inline; solo el propio sitio y la medición (GA4/Clarity) que se
  // carga después de aceptar las cookies.
  const CSP_CATALOGO = [
    "default-src 'self'",
    "script-src 'self' https://www.googletagmanager.com https://www.clarity.ms https://*.clarity.ms",
    "style-src 'self'",
    "img-src 'self' data: https://www.clarity.ms https://*.clarity.ms https://*.google-analytics.com",
    "font-src 'self'",
    "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.clarity.ms https://*.clarity.ms https://api.invitacionesmodernas.com",
    "frame-src 'self' https://www.googletagmanager.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://app.invitacionesmodernas.com https://digital.invitacionesmodernas.com",
    "upgrade-insecure-requests"
  ].join('; ');
  const cabecerasCatalogo = (res) => res.setHeader('Content-Security-Policy', CSP_CATALOGO);

  // 404 real del catálogo: página propia con noindex (guía §3), no el shell SPA.
  // `lang` es el idioma de la dirección que se pidió (inglés en /en/catalogo/…).
  // `pagina` true: una dirección cualquiera del sitio (no de una invitación).
  const notFoundCatalogo = async (res, lang = 'es', pagina = false) => {
    const { renderCatalogNotFound } = await import('./ssr/product-page.js');
    cabecerasCatalogo(res);
    res.status(404).setHeader('X-Robots-Tag', 'noindex').setHeader('Content-Type', 'text/html; charset=utf-8').send(renderCatalogNotFound({ publicUrl: getPublicUrl(), lang, pagina }));
  };

  // ¿El diseño tiene su página en inglés al día? Se guarda junto con la huella
  // de la página española de la que nació: si la española cambió, hay que
  // volver a traducirla.
  const tienePaginaEn = async (item, htmlEs) => {
    const { huellaDePaginaEs, huellaGuardadaEn } = await import('./ssr/productPageEn.js');
    return !!item.product_page_en && huellaGuardadaEn(item.product_page_en) === huellaDePaginaEs(htmlEs);
  };

  // ─── Catálogo SSR — páginas completas del reference, sin SPA encima ──────
  // Guía §2: el servidor manda TODO el HTML en la primera respuesta. Nada de
  // JS: demo y FAQ abren con <details>. Un usuario sin login las ve igual
  // (antes estas rutas caían al shell de React → pantalla vacía/login).
  // Guía §3: 404 real para cualquier ruta de catálogo desconocida y una sola
  // forma de trailing slash (301 a la canónica).

  // Listado (/catalogo/ y /en/catalogo/) y categorías (/catalogo/:evento/ y
  // /en/catalogo/:evento/), canónicas CON slash. Los dos idiomas muestran los
  // mismos diseños y precios; solo cambia el texto. En inglés, el nombre de
  // cada tarjeta sale de la página en inglés del diseño.
  // El listado nombra cada diseño por su perfil y muestra su foto: necesita esas columnas.
  const COLUMNAS_LISTADO = 'slug, slug_en, seo_title, title, event_type, theme, colors, primary_color, secondary_color, filename, design_profile, created_at, updated_at';
  const servirCatalogo = async (req, res, lang, eventType) => {
    const pedida = eventType;
    // La carpeta solo puede tener letras, números y guiones (nada raro llega a
    // las consultas ni a las tablas de nombres).
    if (eventType && !/^[a-z0-9-]+$/.test(eventType)) return await notFoundCatalogo(res, lang);
    // En inglés la carpeta del evento va en inglés (/en/catalogo/quinceanera/):
    // los diseños se guardan con la carpeta en español, así que se buscan por
    // esa y una dirección escrita con la otra carpeta redirige a la correcta.
    const { CARPETA_ES, CARPETA_EN } = await import('./ssr/brand.js');
    const claveEs = eventType ? (lang === 'en' ? CARPETA_ES[eventType] || eventType : eventType) : '';
    const carpetaUrl = eventType ? (lang === 'en' ? CARPETA_EN[claveEs] || claveEs : claveEs) : '';
    if (!req.path.endsWith('/') || (eventType && carpetaUrl !== pedida)) {
      return res.redirect(301, `/${lang === 'en' ? 'en/' : ''}catalogo/${carpetaUrl ? `${carpetaUrl}/` : ''}`);
    }
    const esCategoria = !!claveEs;
    try {
      // El nombre de cada tarjeta sale del perfil guardado del diseño.
      const { asegurarPerfiles } = await import('./ssr/perfilesCatalogo.js');
      await asegurarPerfiles(db);
      // Solo diseños con dirección asignada: sin ella no hay página a donde ir.
      const columnas = lang === 'en' ? `${COLUMNAS_LISTADO}, product_page_en` : COLUMNAS_LISTADO;
      const items = esCategoria
        ? db.prepare(`SELECT ${columnas} FROM catalogo WHERE starred = 1 AND slug IS NOT NULL AND slug != ? AND slug LIKE ? ORDER BY created_at DESC`).all('', `${claveEs}/%`)
        : db.prepare(`SELECT ${columnas} FROM catalogo WHERE starred = 1 AND slug IS NOT NULL AND slug != ? ORDER BY created_at DESC`).all('');
      if (esCategoria && !items.length) return await notFoundCatalogo(res, lang);
      const eventLabel = esCategoria ? (items[0].event_type || claveEs.replace(/-/g, ' ')) : '';
      const { renderCatalogListing } = await import('./ssr/catalog-listing.js');
      const html = renderCatalogListing(items, { publicUrl: getPublicUrl(), db, lang, eventKey: claveEs, eventLabel });
      console.log(`[CATALOGO] ${esCategoria ? `Categoría SSR /${claveEs}/` : 'Listing SSR'} (${lang}): ${items.length} productos destacados`);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      cabecerasCatalogo(res);
      res.send(html);
    } catch (error) {
      console.error('[CATALOGO] Error listado/categoría:', error);
      res.status(500).setHeader('X-Robots-Tag', 'noindex').send(lang === 'en' ? 'Catalog temporarily unavailable' : 'Error interno del catálogo');
    }
  };
  app.get(['/catalogo', '/catalogo/'], (req, res) => servirCatalogo(req, res, 'es'));
  app.get(['/catalogo/:eventType', '/catalogo/:eventType/'], (req, res) => servirCatalogo(req, res, 'es', String(req.params.eventType || '').toLowerCase()));
  app.get(['/en/catalogo', '/en/catalogo/'], (req, res) => servirCatalogo(req, res, 'en'));
  app.get(['/en/catalogo/:eventType', '/en/catalogo/:eventType/'], (req, res) => servirCatalogo(req, res, 'en', String(req.params.eventType || '').toLowerCase()));

  // /catalogo/:eventType/:slug — página de producto (canonical SIN slash)
  app.get('/catalogo/:eventType/:slug', async (req, res) => {
    if (req.path.endsWith('/')) {
      const limpia = req.path.replace(/\/+$/, '');
      const fullSlug = `${req.params.eventType}/${req.params.slug}`;
      let destino = limpia;
      try {
        const actual = db.prepare('SELECT slug FROM catalogo WHERE slug = ? AND starred = 1').get(fullSlug);
        const movido = actual?.slug ? null : db.prepare('SELECT slug FROM catalogo WHERE old_slug = ? AND starred = 1').get(fullSlug);
        if (actual?.slug) destino = `/catalogo/${actual.slug}`;
        else if (movido?.slug && movido.slug !== fullSlug) destino = `/catalogo/${movido.slug}`;
      } catch { /* sin catálogo: solo se quita la barra */ }
      return res.redirect(301, destino);
    }
    try {
      const fullSlug = `${req.params.eventType}/${req.params.slug}`;
      const { asegurarPerfiles } = await import('./ssr/perfilesCatalogo.js');
      await asegurarPerfiles(db);
      const item = db.prepare('SELECT * FROM catalogo WHERE slug = ? AND starred = 1').get(fullSlug);

      if (!item) {
        const moved = db.prepare('SELECT slug FROM catalogo WHERE old_slug = ? AND starred = 1').get(fullSlug);
        if (moved && moved.slug && moved.slug !== fullSlug) {
          return res.redirect(301, `/catalogo/${moved.slug}`);
        }
        return notFoundCatalogo(res);
      }

      // Cargar el HTML de la invitación para detectar módulos incluidos
      let invitationHtml = '';
      try {
        const historicoPath = join(DATA_DIR, 'storage', 'historico', item.filename);
        if (existsSync(historicoPath)) {
          invitationHtml = readFileSync(historicoPath, 'utf8');
        }
      } catch { /* sin invitación: sin detección de módulos */ }

      const { renderProductPage, rutaEnDe } = await import('./ssr/product-page.js');
      // La página sale sin marco: es la que se traduce al inglés y de la que se
      // guarda la huella, así el marco no invalida las traducciones.
      const html = renderProductPage(item, {
        db,
        publicUrl: getPublicUrl(),
        requestPath: `/catalogo/${fullSlug}`,
        invitationHtml,
        chrome: false
      });
      console.log(`[CATALOGO] Producto SSR: ${fullSlug}`);
      // El marco del sitio (encabezado, pie, cookies, medición) se agrega al
      // entregar, en el idioma de la dirección.
      const { conChrome } = await import('./ssr/brand.js');
      const rutaEs = `/catalogo/${fullSlug}`;
      const rutaEn = rutaEnDe(item, rutaEs);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      cabecerasCatalogo(res);
      res.send(conChrome(html, {
        lang: 'es',
        rutaEs,
        rutaEn,
        sinVersionEn: !(await tienePaginaEn(item, html))
      }));
    } catch (error) {
      console.error('Error en SSR de catálogo:', error);
      res.status(500).setHeader('X-Robots-Tag', 'noindex').send('Error interno del catálogo');
    }
  });

  // ─── /en/catalogo/:eventType/:slug — página de producto EN INGLÉS ───────
  // Espejo bilingüe: misma fuente (render ES + traducción Gemini), servida
  // desde catalogo.product_page_en. La ES se renderiza en cada visita y su
  // huella se compara con la que dejó la EN guardada: si la ES cambió
  // (plantilla, datos del diseño), la EN se vuelve a traducir. Antes la EN
  // guardada se servía siempre, aunque ya no se pareciera a la ES.
  // hreflang es/en/x-default conecta ambas; el ES es la base (x-default).
  app.get('/en/catalogo/:eventType/:slug', async (req, res) => {
    try {
      // La carpeta del evento va en inglés (quinceanera, wedding…). Los diseños
      // se guardan con la carpeta en español: se busca por esa, y una dirección
      // escrita con la carpeta equivocada — o una dirección anterior del
      // diseño, o con barra al final — redirige a la correcta.
      const { CARPETA_ES } = await import('./ssr/brand.js');
      const carpeta = String(req.params.eventType || '').toLowerCase();
      const fullSlug = `${(carpeta && CARPETA_ES[carpeta]) || carpeta}/${req.params.slug}`;
      const rutaPedida = `${carpeta}/${req.params.slug}`;
      let item = db.prepare('SELECT * FROM catalogo WHERE (slug = ? OR old_slug = ? OR slug_en = ?) AND starred = 1').get(fullSlug, fullSlug, rutaPedida);
      if (!item || !item.slug) return await notFoundCatalogo(res, 'en');
      const { renderProductPage, rutaEnDe } = await import('./ssr/product-page.js');
      const rutaEs = `/catalogo/${item.slug}`;
      const rutaEn = rutaEnDe(item, rutaEs);
      if (rutaEn !== req.path) return res.redirect(301, rutaEn);
      const slugFinal = item.slug;
      const publicUrl = getPublicUrl();

      // El demo en inglés se prepara/actualiza antes de traducir la página:
      // la página EN enlaza ?lang=en y omite el aviso si el demo está listo.
      // Si se acaba de generar, product_page_en quedó invalidada y se regenera.
      let demoEn = false;
      try {
        const demo = await asegurarDemoEn(item.filename, { db });
        demoEn = !!demo?.completa;
        if (demo?.escrito) item = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(item.id) || item;
      } catch (e) {
        console.warn(`[DEMO-EN] No se pudo preparar el demo EN de ${slugFinal}:`, e.message);
      }

      let invitationHtml = '';
      try {
        const limpia = leerDemoEsLimpia(item.filename, { event: eventoDeItem(item) });
        if (limpia) invitationHtml = limpia.html;
      } catch { /* sin invitación */ }
      const htmlEs = renderProductPage(item, { db, publicUrl, requestPath: rutaEs, invitationHtml, chrome: false });
      const { generarPaginaEn, huellaDePaginaEs, huellaGuardadaEn } = await import('./ssr/productPageEn.js');
      const { conChrome } = await import('./ssr/brand.js');
      // El marco del sitio y los enlaces a las páginas en inglés se agregan al
      // entregar: el HTML guardado (y su huella) queda como se tradujo.
      const paginaEn = (html) => conChrome(html, { lang: 'en', rutaEs, rutaEn });

      if (item.product_page_en && huellaGuardadaEn(item.product_page_en) === huellaDePaginaEs(htmlEs)) {
        console.log(`[CATALOGO-EN] Producto EN (vigente): ${slugFinal}`);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        cabecerasCatalogo(res);
        return res.send(paginaEn(item.product_page_en));
      }

      // Sin página EN todavía, o la ES cambió desde que se tradujo.
      const config = db.prepare('SELECT html_google_api_key, html_google_model FROM admin_config WHERE id = 1').get() || {};
      const { html, traducidos, completa } = await generarPaginaEn(htmlEs, { publicUrl, slug: slugFinal, rutaEn, eventoKey: String(item.slug).split('/')[0], demoEn }, { geminiKey: config.html_google_api_key, geminiModel: config.html_google_model });
      if (html && completa) {
        db.prepare('UPDATE catalogo SET product_page_en = ? WHERE id = ?').run(html, item.id);
      }
      // Sin ningún texto traducido (por ejemplo, la llave de Google sin
      // créditos): la dirección en inglés muestra la página en español, con un
      // aviso, y no se deja que se indexe como si fuera la versión en inglés.
      if (traducidos === 0) {
        console.log(`[CATALOGO-EN] Producto EN sin traducción disponible, se muestra en español: ${slugFinal}`);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        cabecerasCatalogo(res);
        return res.status(200).setHeader('X-Robots-Tag', 'noindex, follow').send(conChrome(htmlEs, { lang: 'en', rutaEs, rutaEn, sinTraduccion: true }));
      }
      console.log(`[CATALOGO-EN] Producto EN ${item.product_page_en ? 'actualizado' : 'generado'} al vuelo: ${slugFinal} (${traducidos} textos${completa ? '' : ' — traducción incompleta, no se guarda'})`);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      cabecerasCatalogo(res);
      res.send(paginaEn(html || htmlEs));
    } catch (error) {
      console.error('Error en SSR de catálogo EN:', error);
      res.status(500).setHeader('X-Robots-Tag', 'noindex').send('Error interno del catálogo');
    }
  });

  // Enlace público directo: generador.invitacionesmodernas.com/boda-de-ana-y-luis-7k2q.
  // Va al final, después de archivos y páginas, y solo acepta lo que tiene
  // forma de enlace de invitación; lo demás pasa a la aplicación.
  app.get('/:slug', (req, res, next) => {
    if (!RX_FORMA_DE_ENLACE.test(req.params.slug)) return next();
    try {
      if (servirInvitacionPublica(req.params.slug, res, { embed: req.query.embed === 'true' })) return;
      // El enlace existió pero su invitación ya no está a la vista (la
      // reemplazó otro diseño o se borró): el mismo aviso que los enlaces
      // anteriores, no la aplicación en blanco.
      if (db.prepare('SELECT 1 FROM invitations WHERE slug = ?').get(req.params.slug)) {
        return res.status(404).send('Invitación no encontrada');
      }
      return next();
    } catch (error) {
      console.error('Error sirviendo invitación pública:', error);
      res.status(500).send('Error interno del servidor');
    }
  });

  // ✅ Catch-all para React Router
  // Solo las pantallas de la aplicación reciben su archivo, y todas se marcan
  // para que Google no las indexe (la inicio es la herramienta, no contenido
  // para buscar). Cualquier otra dirección da un 404 real con página propia:
  // antes el servidor contestaba 200 con la aplicación en blanco.
  const RUTAS_APLICACION = ['/', '/admin', '/admin-login', '/editor'];
  app.get('*', (req, res, next) => {
    // Si es una ruta API, saltar
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/i/') ||
      req.path.startsWith('/sso/')
    ) {
      return next();
    }
    const ruta = req.path.replace(/\/+$/, '') || '/';
    if (RUTAS_APLICACION.includes(ruta) || ruta.startsWith('/editor/')) {
      res.setHeader('X-Robots-Tag', 'noindex');
      return res.sendFile(path.resolve(__dirname, '..', 'dist', 'index.html'));
    }
    console.log(`📨 Dirección sin página (404): ${req.path}`);
    // Un archivo que no existe (una foto, un script viejo) se responde seco.
    if (/\.[a-z0-9]{1,5}$/i.test(req.path)) return res.status(404).setHeader('X-Robots-Tag', 'noindex').end();
    return notFoundCatalogo(res, req.path.startsWith('/en/') ? 'en' : 'es', true);
  });
  
  console.log('🎉 MODO PRODUCCIÓN: Sirviendo frontend desde /dist');
}

app.listen(PORT, () => {
  // Los diseños publicados antes de los perfiles reciben el suyo (leído de su
  // demo) antes de que se generen sus imágenes, que llevan el nombre del diseño.
  import('./ssr/perfilesCatalogo.js').then((m) => m.asegurarPerfiles(db)).then((n) => { if (n) console.log(`[PERFIL] ${n} diseño(s) publicado(s) recibieron su perfil`); }).catch(() => {});
  console.log(`🚀 Servidor Express corriendo en http://localhost:${PORT}`);
  console.log(`📁 Storage path: ${storagePath}`);
  console.log(`🌐 Public URL: ${PUBLIC_URL}`);
  console.log(`🔐 API Base URL: ${API_BASE_URL}`);
});

// ==================== GENERATE HTML ENDPOINT (PROXY SEGURO) ====================

// Función auxiliar para procesar imágenes GEMINI_GENERATE en el HTML
const processGeminiImages = async (html, imageApiKey, imageModel, imageProvider = 'gemini') => {
  const srcRegex = /src=["'](GEMINI_GENERATE:([^"']+))["']/g;
  const bgRegex = /url\(["']?(GEMINI_GENERATE:([^"')]+))["']?\)/g;
  
  const srcMatches = [...html.matchAll(srcRegex)];
  const bgMatches = [...html.matchAll(bgRegex)];
  
  const allMatches = [
    ...srcMatches.map(m => m[1]),
    ...bgMatches.map(m => m[1])
  ];
  
  if (allMatches.length === 0) return html;
  
  const urls = Array.from(new Set(allMatches));
  console.log(`=== PROCESANDO ${urls.length} IMÁGENES (${srcMatches.length} src + ${bgMatches.length} background-image) (provider=${imageProvider}) ===`);
  
  // Lorem Flickr: reemplazar GEMINI_GENERATE:prompt por URLs de loremflickr sin invocar IA
  if (imageProvider === 'loremflickr') {
    const { promptToLoremFlickrUrl } = await import('./imageToBase64.js');
    let newHtml = html;
    let replaced = 0;
    for (const url of urls) {
      const promptText = url.replace('GEMINI_GENERATE:', '').trim();
      const loremUrl = promptToLoremFlickrUrl(promptText);
      newHtml = newHtml.split(url).join(loremUrl);
      replaced++;
    }
    console.log(`=== Lorem Flickr URLs insertadas: ${replaced}/${urls.length} ===`);
    return newHtml;
  }
  
  const { generateImageWithNanoBanana } = await import('./nanoBananaService.js');
  
  const results = await Promise.all(urls.map(async (url) => {
    const promptText = url.replace('GEMINI_GENERATE:', '').trim();
    
    const prompt = `IMPORTANT: Create a beautiful photograph with a COMPLETE BACKGROUND (no transparent backgrounds, no floating elements, no stickers, no isolated objects). The image must have a full scene that can be used as-is. Description: ${promptText}`;
    console.log('Generando imagen:', prompt.substring(0, 60) + '...');
    
    const effectiveModel = imageModel && imageModel.includes('flash') ? imageModel : 'gemini-3.1-flash-image-preview';
    const result = await generateImageWithNanoBanana(
      prompt,
      imageApiKey,
      effectiveModel
    );
    
    if (result.success && result.image) {
      return { url, base64: `data:image/png;base64,${result.image}` };
    }
    console.error('Error generando imagen:', result.error);
    return { url, base64: null };
  }));
  
  let newHtml = html;
  results.forEach(({ url, base64 }) => {
    if (base64) {
      newHtml = newHtml.split(url).join(base64);
    }
  });
  
  return newHtml;
};

// ==================== ITERATE MODULE (per-module iteration, consumes iteration credits) ====================
app.post('/api/iterate-module', authMiddleware, async (req, res) => {
  let creditConsumed = false;
  let userId = null;
  let purchaseIdFromReq = null;
  try {
    const { mode, moduleHtml, iterationDescription, editorConfig, purchaseId, imageMap, styleContext } = req.body;
    userId = req.user.id ? req.user.id.toString() : ensureUserInDB(req.user);
    purchaseIdFromReq = purchaseId;

    if (!purchaseId) {
      return res.status(400).json({ error: 'purchaseId es requerido' });
    }
    if (!mode || (mode !== 'add' && mode !== 'modify')) {
      return res.status(400).json({ error: 'mode debe ser "add" o "modify"' });
    }
    if (!iterationDescription || !iterationDescription.trim()) {
      return res.status(400).json({ error: 'iterationDescription es requerido' });
    }
    if (mode === 'modify' && !moduleHtml) {
      return res.status(400).json({ error: 'moduleHtml es requerido para mode=modify' });
    }

    const plan = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(userId, purchaseId);
    if (!plan) {
      return res.status(404).json({ error: 'Plan no encontrado para este usuario' });
    }

    const iterationAvailable = Math.max(0, plan.iteration_credits - plan.iteration_used);
    if (iterationAvailable < 1) {
      return res.status(400).json({ error: 'No tienes créditos de iteración disponibles en este plan.' });
    }

    db.prepare('UPDATE user_plans SET iteration_used = iteration_used + 1 WHERE user_id = ? AND purchase_id = ?').run(userId, purchaseId);
    creditConsumed = true;
    console.log('🔄 Crédito de iteración descontado. Restantes:', iterationAvailable - 1);

    const configStmt = db.prepare('SELECT * FROM admin_config WHERE id = 1');
    const config = configStmt.get();
    if (!config || !config.html_google_api_key) {
      if (creditConsumed) {
        db.prepare('UPDATE user_plans SET iteration_used = iteration_used - 1 WHERE user_id = ? AND purchase_id = ?').run(userId, purchaseId);
        creditConsumed = false;
      }
      return res.status(500).json({ error: 'No hay API key de Google configurada.' });
    }

    const apiKey = config.html_google_api_key;
    const rawModel = config.html_google_model && config.html_google_model.trim() !== '' && config.html_google_model !== 'gemini-3.1-flash-preview' ? config.html_google_model : 'gemini-flash-latest';
    const model = rawModel;
    const evt = editorConfig?.eventType || '';
    const theme = editorConfig?.theme || '';
    const primaryColor = editorConfig?.primaryColor || '';
    const secondaryColor = editorConfig?.secondaryColor || '';
    const visualStyle = editorConfig?.visualStyle || '';
    const mood = editorConfig?.mood || '';
    // Tipografía vigente de la invitación (el usuario la define en el editor;
    // si no viene, usa la global configurada por el admin).
    const cfgStmt = db.prepare('SELECT default_font_base, default_font_heading FROM admin_config WHERE id = 1');
    const fontCfg = cfgStmt.get();
    const iterFontBase = editorConfig?.fontBase || fontCfg?.default_font_base || 'Playfair Display';
    const iterFontHeading = editorConfig?.fontHeading || fontCfg?.default_font_heading || '';

    let promptText = '';
    if (mode === 'add') {
      promptText = `You are generating ONE HTML module for a digital invitation.
Generate ONLY the module's HTML (a single <section> or <div> wrapper). Do NOT include <html>, <head>, <body>, or <script> tags.
Use Tailwind CSS classes. Include data-gemini-id="[modulename]-[element]" attributes on all editable elements (text, images, iframes).
Match the event context and use Tailwind only. Return raw HTML only, no markdown.

Event type: ${evt}
Theme: ${theme}
Colors: ${primaryColor} / ${secondaryColor}
Visual style: ${visualStyle}
Mood: ${mood}

Module to generate: ${iterationDescription}`;
    } else {
      promptText = `You are modifying ONE HTML module of a digital invitation.
Apply the requested changes to the module HTML below.
CRITICAL: Keep ALL existing data-gemini-id attributes EXACTLY intact. Do not remove, rename, or add new data-gemini-id attributes.
Use Tailwind CSS only. You may change classes, inline styles, colors, and layout. Do NOT change font-family values.
Return ONLY the modified module HTML, no markdown, no <html>/<head>/<body> tags.

Changes requested: ${iterationDescription}

Module HTML:
${moduleHtml}`;
    }

    // Cómo es la invitación AHORA (un módulo real, su paleta y los
    // identificadores que ya usa): el módulo nuevo debe verse como parte de
    // ella, no traer un estilo propio.
    if (mode === 'add' && styleContext) {
      const muestra = String(styleContext.muestra || '').replace(/<script[\s\S]*?<\/script>/gi, '').slice(0, 6000);
      const paleta = styleContext.paleta && Object.keys(styleContext.paleta).length ? JSON.stringify(styleContext.paleta) : `${primaryColor} / ${secondaryColor}`;
      const idsUsados = Array.isArray(styleContext.ids) ? styleContext.ids.join(', ') : '';
      if (muestra) {
        promptText += `

===== CURRENT INVITATION (MANDATORY: FOLLOW ITS STYLE) =====
This is a real module of the invitation the new module will join:
---8<---
${muestra}
--->8---
The new module MUST look like it belongs to this invitation: same fonts, same colors (palette in use: ${paleta}), same border radii, spacing, textures, decorative resources and level of ornament. Do NOT invent a different style.
These data-gemini-id values are ALREADY used elsewhere in the invitation; do NOT reuse them (invent a new module name for yours): ${idsUsados}
Prefer the same CSS variables / color tokens the sample uses (for example var(--primary-color)) over hard-coded colors.
===== END CURRENT INVITATION =====`;
      }
    }

    // Directiva de tipografía unificada para el módulo generado/editado.
    promptText += `\n\n===== TYPOGRAPHY (MANDATORY) =====\n`;
    promptText += `All text MUST use the Google Font "${iterFontBase}" as font-family for body/paragraph text.\n`;
    if (iterFontHeading) {
      promptText += `Headings (h1-h6) MUST use the Google Font "${iterFontHeading}".\n`;
    } else {
      promptText += `Headings (h1-h6) also use "${iterFontBase}".\n`;
    }
    promptText += `Load fonts with <link href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(iterFontBase).replace(/%20/g, '+')}${iterFontHeading ? `&family=${encodeURIComponent(iterFontHeading).replace(/%20/g, '+')}` : ''}&display=swap" rel="stylesheet"> only if the module needs its own <head> (normally NOT required).\n`;
    promptText += `===== END TYPOGRAPHY =====`;

    // BILINGÜE: una invitación hecha en inglés no puede recibir un módulo en
    // español (el nuevo salía con "Corte de Honor", "Damas de Honor"…). El
    // editor manda el idioma en que está escrita la invitación.
    if (editorConfig?.language === 'en') {
      promptText += `\n\n===== LANGUAGE (MANDATORY) =====\nThe invitation is written in ENGLISH. Write every visible text of the module (titles, labels, button texts, sample names, image alt texts) in natural English. The "Changes requested" or "Module to generate" description may be written in Spanish: it is only the instruction; the module itself goes in English.\n===== END LANGUAGE =====`;
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: promptText }] }],
        generationConfig: {
          temperature: 0.7,
          topP: 0.9,
          topK: 40,
          maxOutputTokens: 65536
        }
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error?.message || `Gemini HTTP ${response.status}`);
    }

    const data = await response.json();
    const allParts = data.candidates?.[0]?.content?.parts || [];
    const contentParts = allParts.filter((p) => p?.text && !p?.thought);
    const generatedText = contentParts.map((p) => p.text).join('\n');

    if (!generatedText || generatedText.trim().length < 20) {
      throw new Error('Gemini devolvió una respuesta vacía.');
    }

    let cleaned = generatedText.replace(/```html\s*/g, '').replace(/```\s*/g, '').replace(/```/g, '').trim();

    // Si Gemini devuelve un documento HTML completo, extraer solo el body
    const fullHtmlMatch = cleaned.match(/<html[\s\S]*?<\/html>/i) || cleaned.match(/<!DOCTYPE[\s\S]*?<\/html>/i);
    if (fullHtmlMatch) {
      const parser = parseHTML(fullHtmlMatch[0]);
      const bodyContent = parser.document.body?.innerHTML;
      if (bodyContent) cleaned = bodyContent.trim();
    }

    // Reestablecer imágenes base64 desde el mapa de placeholders
    if (imageMap && typeof imageMap === 'object') {
      for (const [placeholder, base64] of Object.entries(imageMap)) {
        cleaned = cleaned.split(placeholder).join(base64);
      }
      console.log('🖼️ Imágenes base64 reestablecidas:', Object.keys(imageMap).length);
    }

    console.log('✅ Módulo iterado generado, length:', cleaned.length);

    // Vocabulario por evento (bidireccional): la iteración parte de módulos
    // del rack que pueden ser XV ("Mis XV años") o boda ("Padre del Novio").
    // Si el evento de la invitación no coincide, se reescribe antes de
    // devolver el módulo.
    try {
      if (evt && (/quincea[nñ]er|chambel|\bvals\b|mis\s+(?:xv|quince|15)\b|\bquince\s+a[nñ]os|\bnovias?\b|\bnovios?\b|\besposos\b|nuestra\s+boda|nuestro\s+matrimonio/i.test(cleaned))) {
        const { document: docIter } = parseHTML(`<!DOCTYPE html><html><body>${cleaned}</body></html>`);
        const ajustesIter = adaptarVocabularioEvento(docIter, evt);
        if (ajustesIter.length) {
          cleaned = docIter.body ? docIter.body.innerHTML : cleaned;
          console.log(`🎯 Vocabulario adaptado a "${evt}" (iteración): ${ajustesIter.length} textos`);
        }
      }
    } catch (vocabErr) {
      console.warn('[VOCAB] adaptación en iteración omitida:', vocabErr?.message);
    }

    res.json({ html: cleaned });
  } catch (error) {
    console.error('Error en /api/iterate-module:', error);

    if (creditConsumed && userId && purchaseIdFromReq) {
      try {
        db.prepare('UPDATE user_plans SET iteration_used = iteration_used - 1 WHERE user_id = ? AND purchase_id = ?').run(userId, purchaseIdFromReq);
        console.log('🔄 Crédito de iteración restaurado por error');
      } catch (restoreError) {
        console.error('Error restaurando crédito de iteración:', restoreError);
      }
    }

    const errorMsg = error.message?.includes('Empty response')
      ? 'Gemini devolvió una respuesta vacía. Intenta de nuevo.'
      : error.message?.includes('API key')
      ? 'Error de autenticación con Gemini. Revisa la API key.'
      : error.message || 'Error al iterar módulo';
    res.status(500).json({ error: errorMsg });
  }
});

app.post('/api/generate-html', authMiddleware, async (req, res) => {
  try {
    const { prompt, attachments, editorConfig, imageFiles, promptInstruction, purchaseId } = req.body;
    const userId = ensureUserInDB(req.user);

    if (!purchaseId) {
      return res.status(400).json({ error: 'purchaseId es requerido' });
    }

    const plan = db.prepare('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?').get(userId, purchaseId);
    if (!plan) {
      return res.status(404).json({ error: 'Plan no encontrado para este usuario' });
    }

    const generationAvailable = Math.max(0, plan.generation_credits - plan.generation_used);
    if (generationAvailable < 1) {
      return res.status(400).json({ error: 'No tienes créditos de generación disponibles en este plan.' });
    }

    db.prepare('UPDATE user_plans SET generation_used = generation_used + 1 WHERE user_id = ? AND purchase_id = ?').run(userId, purchaseId);
    console.log('💳 Crédito de generación descontado del plan. Restantes:', generationAvailable - 1);

    const planConfigRow = db.prepare('SELECT has_rsvp FROM plan_config WHERE plan_slug = ?').get(plan.plan_slug);
    const hasRsvp = planConfigRow?.has_rsvp === 1;
    console.log('📋 Plan RSVP:', hasRsvp ? 'HABILITADO' : 'DESHABILITADO', '| plan_slug:', plan.plan_slug);

    let rsvpInstruction = '';
    if (hasRsvp) {
      rsvpInstruction = `\n\n===== RSVP / CONFIRMACION MODULE (MANDATORY) =====\nYou MUST include a "confirmacion" (RSVP) module in this invitation. This module MUST be purely INFORMATIONAL — do NOT include any form, button, or interactive element for confirming attendance. The module MUST contain a message similar to: "Si estás invitado a este evento, por favor revisa tu correo, SMS o WhatsApp donde recibirás un enlace único que te permitirá confirmar tu asistencia." Style it as a distinct section with data-gemini-id="confirmacion-texto" on the main text element. Use data-gemini-id prefix "confirmacion-" for all elements in this section. ===== END RSVP MODULE =====`;
    } else {
      rsvpInstruction = `\n\n===== RSVP / CONFIRMACION MODULE (FORBIDDEN) =====\nYou MUST NOT include any "confirmacion", RSVP, or attendance confirmation module/section in this invitation. Do NOT add any section about confirming attendance. ===== END RSVP FORBIDDEN =====`;
    }
    
    // Obtener configuración actual
    const configStmt = db.prepare('SELECT * FROM admin_config WHERE id = 1');
    const config = configStmt.get();
    
    if (!config) {
      db.prepare('UPDATE user_plans SET generation_used = generation_used - 1 WHERE user_id = ? AND purchase_id = ?').run(userId, purchaseId);
      return res.status(500).json({ error: 'Configuración no encontrada' });
    }
    
    console.log('=== GENERATE HTML DEBUG ===');
    console.log('Provider:', config.html_provider);
    console.log('html_api_key exists:', !!config.html_api_key);
    console.log('html_google_api_key exists:', !!config.html_google_api_key);
    console.log('html_google_model:', config.html_google_model);
    console.log('==========================');
    
    let htmlResult = '';
    const useModularRAG = config.use_modular_rag === 1;
    const useAgentOrchestrator = config.use_agent_orchestrator === 1;
    const useRagTemplates = config.use_rag_templates === 1;
    console.log('\ud83e\udde9 Modular RAG:', useModularRAG ? 'ACTIVADO' : 'DESACTIVADO');
    console.log('\ud83e\ud916 Agent Orchestrator:', useAgentOrchestrator ? 'ACTIVADO' : 'DESACTIVADO');
    console.log('\ud83d\udcc4 RAG Templates:', useRagTemplates ? 'ACTIVADO' : 'DESACTIVADO');

    // ===== RAG VISUAL (rack de imágenes) — método ALTERNO del administrador =====
    // Solo actúa si el admin lo activó Y el modelo pasó el test de visión.
    // Si la imagen de referencia no se resuelve o la generación falla, se cae
    // al flujo modular/orchestrator existente SIN interrumpir al usuario.
    if (config.visual_rack_enabled === 1 && config.visual_rack_vision_verified === 1) {
      try {
        const reference = await visualRack.resolveVisualReference({
          referenceId: editorConfig?.visualReferenceId || null,
          attachments: Array.isArray(attachments) ? attachments : []
        });
        if (reference) {
          console.log('\ud83d\udcf7 [VISUAL] RAG Visual ACTIVO: generando desde imagen de referencia...');
          const visualResult = await visualRack.generateVisualInvitation({
            config,
            editorConfig: editorConfig || {},
            prompt,
            reference,
            userId,
            hasRsvp
          });
          if (visualResult?.html) {
            htmlResult = visualResult.html;
          }
        } else {
          console.log('\u26a0\ufe0f [VISUAL] Sin imagen de referencia disponible; usando flujo modular.');
        }
      } catch (visualError) {
        console.error('\u26a0\ufe0f [VISUAL] RAG Visual fall\u00f3, cayendo al flujo modular:', visualError.message);
        htmlResult = '';
      }
    }

    // DEBUG: Ver qué API key se usa realmente
    console.log('===== DEBUG API KEY =====');
    console.log('Config from DB:', config.html_google_api_key ? 'API key configurada' : 'NO HAY');
    console.log('======================');

    // ===== PROVEEDORES DE IMÁGENES GRATUITOS (proceso independiente) =====
    // Si el admin activó un proveedor gratuito, la orquestación corre en modo
    // loremflickr (Nano Banana NUNCA se invoca) y las imágenes las resuelve
    // freeImageService tras la generación. Con 'none' este bloque es un no-op
    // y el flujo original queda byte a byte igual.
    const freeImageCfg = config.free_image_provider && config.free_image_provider !== 'none' ? {
      provider: config.free_image_provider,
      agentic: config.free_image_agentic !== 0,
      pexelsKey: config.free_image_pexels_key || '',
      pollinationsToken: config.free_image_pollinations_token || ''
    } : null;

    if (config.html_google_api_key) {
	const geminiOptions = {
        eventType: editorConfig?.eventType,
        theme: editorConfig?.theme,
        primaryColor: editorConfig?.primaryColor,
        secondaryColor: editorConfig?.secondaryColor,
        visualStyle: editorConfig?.visualStyle,
        mood: editorConfig?.mood,
        eventDate: editorConfig?.eventDate,
        eventTime: editorConfig?.eventTime,
        eventDetails: editorConfig?.eventDetails,
        // Tipografía: SIEMPRE desde la configuración del admin (Google Fonts
        // global para textos y títulos). El usuario final ya no la elige en
        // el generador; podrá cambiarla después desde el editor.
        ...(config.default_font_base ? { fontBase: config.default_font_base } : {}),
        ...(config.default_font_heading ? { fontHeading: config.default_font_heading } : {}),
        imageFiles: imageFiles || [],
        promptInstruction: (promptInstruction || '') + rsvpInstruction,
        imageApiKey: config.image_api_key || '',
        imageModel: config.image_model || 'gemini-3.1-flash-image-preview',
        // Con proveedor gratuito activo la orquestación corre en modo loremflickr:
        // resolvePlaceholders/ensureRequiredImages devuelven sin tocar Nano Banana
        // y los placeholders quedan como URLs loremflickr para freeImageService.
        imageProvider: freeImageCfg ? 'loremflickr' : (config.image_provider || 'gemini'),
        userId: userId, // Pasar userId para tracking de uso RAG
        useRagTemplates: useRagTemplates,
        hasRsvp: hasRsvp
      };

      const attachmentsForGemini = Array.isArray(attachments) ? attachments : [];

      // Flujo de generación con prioridad: RAG Visual (si produjo HTML) > Modular RAG > Agent Orchestrator > generateWithGemini directo
      // - RAG Visual: ya se ejecutó arriba si el admin lo activó; si falló, htmlResult viene vacío.
      // - Modular RAG: orquestación modular (select/adapt/assemble de módulos) - runModularOrchestration
      //   tiene fallback interno a runOrchestration si no encuentra módulos en la KB.
      // - Agent Orchestrator: orquestación tradicional.
      // - generateWithGemini: generación directa sin orquestación.
      if (!htmlResult && useModularRAG) {
        try {
          console.log('\ud83e\udde9 [MODULAR] Iniciando runModularOrchestration...');
          const { runModularOrchestration } = await import('./agentOrchestrator.js');
          htmlResult = await runModularOrchestration(
            prompt,
            config.html_google_api_key,
            config.html_google_model || 'gemini-flash-latest',
            geminiOptions,
            attachmentsForGemini
          );
        } catch (modularError) {
          console.error('\u26a0\ufe0f Modular Orchestrator fall\u00f3:', modularError.message);
          if (useAgentOrchestrator) {
            try {
              console.log('\ud83e\ud916 [FALLBACK] Intentando Agent Orchestrator tradicional...');
              const { runOrchestration } = await import('./agentOrchestrator.js');
              htmlResult = await runOrchestration(
                prompt,
                config.html_google_api_key,
                config.html_google_model || 'gemini-flash-latest',
                geminiOptions,
                attachmentsForGemini
              );
            } catch (orchestratorError) {
              console.error('\u26a0\ufe0f Agent Orchestrator tambi\u00e9n fall\u00f3, usando generateWithGemini:', orchestratorError.message);
              const { generateWithGemini } = await import('./geminiService.js');
              htmlResult = await generateWithGemini(
                prompt,
                config.html_google_api_key,
                config.html_google_model || 'gemini-flash-latest',
                geminiOptions,
                attachmentsForGemini
              );
            }
          } else {
            console.log('\ud83d\udcbb [FALLBACK] Sin Agent Orchestrator, usando generateWithGemini directo...');
            const { generateWithGemini } = await import('./geminiService.js');
            htmlResult = await generateWithGemini(
              prompt,
              config.html_google_api_key,
              config.html_google_model || 'gemini-flash-latest',
              geminiOptions,
              attachmentsForGemini
            );
          }
        }
      } else if (useAgentOrchestrator) {
        try {
          const { runOrchestration } = await import('./agentOrchestrator.js');
          htmlResult = await runOrchestration(
            prompt,
            config.html_google_api_key,
            config.html_google_model || 'gemini-flash-latest',
            geminiOptions,
            attachmentsForGemini
          );
        } catch (orchestratorError) {
          console.error('\u26a0\ufe0f Agent Orchestrator fall\u00f3, usando fallback:', orchestratorError.message);
          const { generateWithGemini } = await import('./geminiService.js');
          htmlResult = await generateWithGemini(
            prompt,
            config.html_google_api_key,
            config.html_google_model || 'gemini-flash-latest',
            geminiOptions,
            attachmentsForGemini
          );
        }
      } else {
        const { generateWithGemini } = await import('./geminiService.js');
        htmlResult = await generateWithGemini(
          prompt,
          config.html_google_api_key,
          config.html_google_model || 'gemini-flash-latest',
          geminiOptions,
          attachmentsForGemini
        );
      }
    } else if (!htmlResult) {
      // Sin key de Google y sin HTML del RAG Visual: no hay forma de generar.
      db.prepare('UPDATE user_plans SET generation_used = generation_used - 1 WHERE user_id = ? AND purchase_id = ?').run(userId, purchaseId);
      res.status(500).json({ error: 'No hay API key de Google configurada. Configúrala en el panel de admin.' });
      return;
    }
    
// ===== Proceso agéntico de imágenes gratuitas (alternativa a Nano Banana) =====
    // Solo se activa si el admin seleccionó un proveedor gratuito. Sustituye
    // las URLs loremflickr por imágenes del proveedor (base64, autocontenidas),
    // con prompts redactados por el modelo HTML de Gemini (paso agéntico) y
    // caché en disco. El flujo Nano Banana original no se modifica.
    if (freeImageCfg) {
      try {
        const { processHtmlWithFreeImages } = await import('./freeImageService.js');
        const freeResult = await processHtmlWithFreeImages(htmlResult, {
          provider: freeImageCfg.provider,
          eventType: editorConfig?.eventType,
          theme: editorConfig?.theme,
          geminiKey: config.html_google_api_key,
          geminiModel: config.html_google_model || 'gemini-flash-latest',
          pexelsKey: freeImageCfg.pexelsKey,
          pollinationsToken: freeImageCfg.pollinationsToken,
          agentic: freeImageCfg.agentic
        });
        htmlResult = freeResult.html;
        console.log(
          `[FREE-IMAGES] ✅ Proveedor "${freeImageCfg.provider}": ${freeResult.replaced}/${freeResult.total} imágenes` +
          ` (prompts ${freeResult.promptMode}, ${freeResult.cached} cacheadas, ${(freeResult.ms / 1000).toFixed(1)}s)` +
          (freeResult.failed ? ` — ⚠ ${freeResult.failed} conservadas como loremflickr` : '')
        );
      } catch (freeError) {
        console.error('[FREE-IMAGES] ⚠ Proveedor gratuito falló; se conservan las URLs loremflickr:', freeError.message);
      }
    }

// Compilar TODAS las imágenes a base64 (locales + AI generadas)
    // Esto asegura que la invitación sea completamente autocontenida
    const { compileAllImagesToBase64 } = await import('./imageToBase64.js');
    // Con proveedor gratuito activo se pasa 'loremflickr' para que este paso
    // JAMÁS invoque Nano Banana: solo incrusta las imágenes locales /img/ y
    // barre los restos según el modo loremflickr existente.
    htmlResult = await compileAllImagesToBase64(htmlResult, config.image_api_key, config.image_model, freeImageCfg ? 'loremflickr' : (config.image_provider || 'gemini'));
    
    const historicoPath = join(DATA_DIR, 'storage', 'historico');
    if (!existsSync(historicoPath)) {
      mkdirSync(historicoPath, { recursive: true });
    }
    const historicoFilename = `invitacion_${Date.now()}.html`;
    const historicoFilePath = join(historicoPath, historicoFilename);
    writeFileSync(historicoFilePath, htmlResult, 'utf-8');
    console.log('📁 Invitación (generación IA) guardada en historico:', historicoFilename);
    
    const meta = extractMetadataFromHTML(htmlResult);
    const userData = extractUserDataFromHTML(htmlResult);

    // Construir seoCard: fuente única de datos para generateSEOPage.
    // Prioriza options de generación (editorConfig del request body) porque
    // eventType/title aquí ya son correctos; fallback a meta extraída del HTML
    // y user_data del HTML. Nota: geminiOptions está fuera de scope aquí
    // (se declara dentro del if config.html_google_api_key), usar editorConfig.
    // IMPORTANTE: la página de producto promociona una PLANTILLA del catálogo,
    // no un evento concreto — NO se pasan fecha/hora/ubicaciones/padres/etc.
    // (el comprador pondrá sus propios datos al personalizar). Solo identidad
    // del producto: evento, tema, colores, nombres demo y título.
    const seoCard = {
      eventType: editorConfig?.eventType || meta.eventType || 'General',
      theme: editorConfig?.theme || meta.theme || 'Elegante',
      primaryColor: editorConfig?.primaryColor || meta.primaryColor || '',
      secondaryColor: editorConfig?.secondaryColor || meta.secondaryColor || '',
      names: userData.names || '',
      title: meta.title || '',
      slugSuggestion: '',
      description: ''
    };
    // slugSuggestion simple: <eventType-slug>/<names-slug>
    {
      const base = (seoCard.eventType || 'invitacion')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const nameSlug = (seoCard.names || 'invitacion')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'invitacion';
      seoCard.slugSuggestion = `${base}/${nameSlug}`;
    }

    try {
      const insertMetaStmt = db.prepare(`
        INSERT INTO catalogo (filename, title, event_type, theme, colors, tags, primary_color, secondary_color, event_date, event_time, user_data, seo_card, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `);
      insertMetaStmt.run(
        historicoFilename,
        meta.title || '',
        meta.eventType || '',
        meta.theme || '',
        JSON.stringify(meta.colors || []),
        JSON.stringify(meta.tags || []),
        meta.primaryColor || '',
        meta.secondaryColor || '',
        seoCard.eventDate || '',
        seoCard.eventTime || '',
        JSON.stringify(userData),
        JSON.stringify(seoCard)
      );
      console.log('📊 Metadata guardada en tabla catalogo:', meta.title);
    } catch (metaError) {
      console.error('Error guardando metadata:', metaError);
    }
    
    // Vocabulario por evento (BIDIRECCIONAL): los módulos del rack mezclan
    // diseños XV ("Mis XV años", "la quinceañera") y de boda ("Padre del
    // Novio", "Nuestra boda"). Se adapta TODO el HTML generado al evento
    // elegido ANTES de devolverlo — así el historial ya se ve coherente.
    try {
      const evtGen = editorConfig?.eventType || '';
      const HUELLA_MIXTA = /quincea[nñ]er|chambel|\bvals\b|mis\s+(?:xv|quince|15)\b|\bquince\s+a[nñ]os|\bnovias?\b|\bnovios?\b|\besposos\b|nuestra\s+boda|nuestro\s+matrimonio/i;
      if (evtGen && HUELLA_MIXTA.test(htmlResult)) {
        const { document: docGen } = parseHTML(/^<!DOCTYPE/i.test(htmlResult) || /<html[\s>]/i.test(htmlResult)
          ? htmlResult
          : `<!DOCTYPE html><html><body>${htmlResult}</body></html>`);
        const ajustesGen = adaptarVocabularioEvento(docGen, evtGen);
        if (ajustesGen.length) {
          htmlResult = docGen.documentElement
            ? '<!DOCTYPE html>\n' + docGen.documentElement.outerHTML
            : (docGen.body ? docGen.body.innerHTML : htmlResult);
          console.log(`🎯 Vocabulario adaptado a "${evtGen}" (generación): ${ajustesGen.length} textos`);
        }
      }
    } catch (vocabErr) {
      console.warn('[VOCAB] adaptación en generación omitida:', vocabErr?.message);
    }

    // BILINGÜE: si el usuario trabaja en inglés, el HISTÓRICO queda en
    // español (SEO/historial) pero la RESPUESTA — la invitación que el
    // usuario edita, guarda y comparte — se traduce al inglés.
    try {
      if (editorConfig?.language === 'en' && htmlResult) {
        const { traducirInvitacionAIngles } = await import('./invitationTranslator.js');
        const t0 = Date.now();
        const r = await traducirInvitacionAIngles(htmlResult, { geminiKey: config.html_google_api_key, geminiModel: config.html_google_model });
        htmlResult = r.html;
        console.log(`🌐 Invitación traducida al inglés (generate-html): ${r.traducidos} textos, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      }
    } catch (trErr) {
      console.warn('[TRANSLATE] falló traducción al inglés (se entrega en español):', trErr.message);
    }

    // Paleta del código de vestimenta elegida en el asistente (si vino):
    // se guarda en cada sección de vestimenta y se inyecta el runtime que la pinta.
    const paletaVestimentaGen = parsearPaleta(editorConfig?.vestimentaPaleta);
    if (paletaVestimentaGen.length && htmlResult) {
      try {
        const full = /^<!DOCTYPE/i.test(htmlResult) || /<html[\s>]/i.test(htmlResult)
          ? htmlResult
          : `<!DOCTYPE html><html><head></head><body>${htmlResult}</body></html>`;
        const { document: docVest } = parseHTML(full);
        const nVest = aplicarPaletaVestimentaADocumento(docVest, paletaVestimentaGen);
        if (nVest) {
          htmlResult = docVest.documentElement
            ? '<!DOCTYPE html>\n' + docVest.documentElement.outerHTML
            : (docVest.body ? docVest.body.innerHTML : htmlResult);
          console.log(`👗 Paleta de vestimenta aplicada en generación: ${nVest} sección(es)`);
        }
      } catch (palErr) {
        console.warn('[VESTIMENTA] paleta en generación omitida:', palErr?.message);
      }
    }

    res.json({ html: htmlResult });
  } catch (error) {
    console.error('Error generando HTML:', error);
    
    // Restaurar crédito de generación si hay error
    try {
      const userId = req.user?.id ? req.user.id.toString() : null;
      const pId = req.body?.purchaseId;
      if (userId && pId) {
        db.prepare('UPDATE user_plans SET generation_used = generation_used - 1 WHERE user_id = ? AND purchase_id = ?').run(userId, pId);
        console.log('💳 Crédito de generación restaurado por error');
      }
    } catch (restoreError) {
      console.error('Error restoring credit:', restoreError);
    }
    
    const errorMsg = error.message?.includes('Empty response')
      ? 'Gemini devolvió una respuesta vacía. Intenta de nuevo.'
      : error.message?.includes('API key')
      ? 'Error de autenticación con Gemini. Revisa la API key.'
      : error.message || 'Error al generar HTML';
    res.status(500).json({ error: errorMsg });
  }
});

// ==================== EVENT DATA — datos específicos de la invitación ====================
// El cliente recolecta datos del evento durante la generación (pantalla de
// loading) y necesita colocarlos en los módulos generados. Aquí SOLO corre la
// fase IA: el cliente ya aplicó el pase determinista (compartido en
// server/eventDataSchema.js) y nos envía un ÍNDICE compacto de nodos
// editables — nunca el HTML completo ni imágenes base64 (ahorro de tokens).
// Este endpoint NUNCA responde error HTTP: si algo falla devuelve
// { items: [], aiError } y el cliente continúa con el resultado determinista.


app.post('/api/event-data/ai-fill', authMiddleware, async (req, res) => {
  try {
    const { eventType = '', data = {}, targets = [] } = req.body || {};
    if (!Array.isArray(targets) || targets.length === 0 || !data || typeof data !== 'object') {
      return res.json({ items: [], usedAI: false, aiError: 'sin targets o datos' });
    }

    const config = db.prepare('SELECT * FROM admin_config WHERE id = 1').get();
    const apiKey = config && (config.html_google_api_key || config.gemini_api_key);
    if (!apiKey) {
      return res.json({ items: [], usedAI: false, aiError: 'sin API key de Gemini configurada' });
    }

    const schema = resolveSchema(eventType);
    const withData = schema.fields.filter((f) => {
      const v = String(data[f.key] || '').trim();
      if (!v) return false;
      // fecha/hora ya las coloca el pase determinista y el generador base
      return f.key !== 'fecha' && f.key !== 'hora';
    });
    if (withData.length === 0) {
      return res.json({ items: [], usedAI: false, aiError: 'sin datos nuevos que colocar' });
    }

    const datosBlock = withData
      .map((f) => `- campo "${f.key}" (${f.label}): "${String(data[f.key]).trim().slice(0, 200)}"`)
      .join('\n');

    const targetLines = targets
      .slice(0, 400)
      .map((t) => `#${t.i} | módulo:${t.m || '?'} | id:${t.id || '-'} | key:${t.k || '-'} | texto: ${String(t.t || '').replace(/\s+/g, ' ').slice(0, 150)}`)
      .join('\n');

    const dosFestejados = schema.fields.some((f) => f.key === 'nombres_novia') && schema.fields.some((f) => f.key === 'nombres_novio');
    const contextoEvento = `Tipo de evento: ${eventType || 'evento'} — ${dosFestejados
      ? 'DOS festejados (boda): cada nombre va en su slot (novia/novio, sus respectivos padres).'
      : 'UN SOLO festejado (quinceañera/bautizo/cumpleaños/etc.): NO existe pareja ni segunda familia.'}`;

    const prompt = `Eres un colocador de datos para invitaciones digitales. Los módulos de la invitación fueron generados con placeholders genéricos y el usuario te da sus datos reales.

===== CONTEXTO DEL EVENTO =====
${contextoEvento}
===== FIN CONTEXTO =====

===== DATOS REALES DEL CLIENTE =====
${datosBlock}
===== FIN DATOS =====

===== NODOS EDITABLES DE LA INVITACIÓN (índice compacto) =====
${targetLines}
===== FIN NODOS =====

TAREA: decide en qué nodo va cada dato. Reglas:
1. Cada dato va al nodo cuyo texto actual es el placeholder equivalente (ej. "Nombre de la Novia" recibe el nombre de la novia; "Nombre Papá & Nombre Mamá" recibe los padres; direcciones, lugares, fechas límite, códigos de vestimenta, itinerarios y mensajes igual).
2. NO inventes datos ni rellenes nodos sin correspondencia clara: si un dato no tiene nodo, omítelo.
3. NO toques etiquetas de rol (ej. "Padrinos de alianzas") ni títulos de sección: esos se quedan igual. EXCEPCIÓN en la regla 7.
4. Si un nodo de itinerario/lista recibe varias líneas, inclúyelas con saltos de línea \\n.
5. Conserva conectores naturales: para parejas usa " & " entre nombres si el placeholder lo usa.
6. Itinerario: si el cliente dio líneas "HH:MM actividad", distribúyelas entre los nodos de hora/título/detalle de los hitos del itinerario cuando sea claro; si no, colócalas completas en el primer hito.
7. COHERENCIA CON EL TIPO DE EVENTO (crítico):
   - Si es de UN SOLO festejado y un nodo muestra un segundo nombre/cónyuge que NO existe en los datos (ej. "Nombre", "Nombre del esposo/esposa", "y Nombre"), devuelve "t": "" (cadena vacía) para LIMPIAR ese nodo.
   - Si es de UN SOLO festejado y los rótulos hablan de pareja ("Padres de la novia" + "Padres del novio"): el primero se queda (o se reescribe como "Mis papás" si el texto actual aún es el placeholder) y el nodo de rótulo de la segunda familia se limpia con "t": "".
   - En boda (dos festejados) NO apliques esta regla: ambos lados se quedan.
8. Puedes devolver "t": "" (cadena vacía) para vaciar un nodo que no aplica. NUNCA dejes visible un placeholder "Nombre…" en el resultado final.

Responde SOLO con JSON válido, sin markdown:
{"items":[{"i":<número del nodo>,"t":"<texto final exacto para ese nodo, o cadena vacía para limpiar>"}]}`;

    const model = (config.html_google_model || 'gemini-flash-latest').trim();

    const llamar = async (modelo) => {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`;
      return fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 8192 }
        })
      });
    };

    let response = await llamar(model);
    // El modelo configurado puede no existir en esta key: un reintento con
    // el alias estable antes de rendirse (el pase IA coloca datos en las
    // invitaciones sin placeholders canónicos).
    if (!response.ok && (response.status === 404 || response.status === 400)) {
      console.warn('[EVENT-DATA AI-FILL] modelo', model, response.status, '→ reintento con gemini-flash-latest');
      response = await llamar('gemini-flash-latest');
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.warn('[EVENT-DATA AI-FILL] Gemini', response.status, detail.slice(0, 200));
      return res.json({ items: [], usedAI: false, aiError: `gemini ${response.status}` });
    }

    const jd = await response.json();
    const text = (jd?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    const jsonText = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return res.json({ items: [], usedAI: true, aiError: 'respuesta no-JSON de Gemini' });
    }

    const validIdx = new Set(targets.map((t) => t.i));
    const items = (Array.isArray(parsed.items) ? parsed.items : [])
      .filter((it) => it && validIdx.has(Number(it.i)) && typeof it.t === 'string' && it.t.trim().length > 0)
      .map((it) => ({ i: Number(it.i), t: String(it.t).trim().slice(0, 300) }));

    console.log(`[EVENT-DATA AI-FILL] ${items.length} colocación(es) para "${eventType}" (${targets.length} nodos indexados)`);
    res.json({ items, usedAI: true });
  } catch (error) {
    // NUNCA fallar: el cliente continúa con el resultado determinista.
    console.error('[EVENT-DATA AI-FILL] error (fallback determinista en cliente):', error.message);
    res.json({ items: [], usedAI: false, aiError: error.message });
  }
});


// ==================== RAG KNOWLEDGE BASE ENDPOINTS ====================

// GET /api/admin/rag-templates - Listar todas las plantillas
app.get('/api/admin/rag-templates', adminMiddleware, (req, res) => {
  try {
    const templates = db.prepare(`
      SELECT id, style_id, style_name, description, category, theme_tags, 
             is_active, created_at, updated_at,
             filename, colors, required_tags, ui_elements,
             color_palette,
             CASE WHEN html_content IS NOT NULL AND html_content != '' THEN 1 ELSE 0 END as has_html_content,
             CASE WHEN html_content IS NOT NULL THEN length(html_content) ELSE 0 END as html_size,
             html_content
      FROM knowledge_base 
      ORDER BY created_at DESC
    `).all();

    const withValidation = templates.map(t => {
      const hasHtml = t.has_html_content === 1;
      let validation = null;
      if (hasHtml && t.html_content) {
        try {
          validation = validateTemplate(t.html_content, t.category);
        } catch (e) {
          validation = null;
        }
      }
      delete t.html_content;
      return { ...t, validation };
    });
    
    res.json({ templates: withValidation });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/rag-templates/backup - Descargar backup de knowledge_base
app.get('/api/admin/rag-templates/backup', adminMiddleware, (req, res) => {
  try {
    const templates = db.prepare('SELECT * FROM knowledge_base ORDER BY created_at ASC').all();
    const backup = {
      version: 1,
      exported_at: new Date().toISOString(),
      data: { knowledge_base: templates }
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="rag-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(backup);
  } catch (error) {
    console.error('Error creating RAG backup:', error);
    res.status(500).json({ error: 'Error al crear backup de plantillas RAG' });
  }
});

// POST /api/admin/rag-templates/backup - Importar backup de knowledge_base (sobrescribe existentes)
app.post('/api/admin/rag-templates/backup', adminMiddleware, (req, res) => {
  try {
    const backup = req.body;

    if (!backup || !backup.version || !backup.data || !Array.isArray(backup.data.knowledge_base)) {
      return res.status(400).json({ error: 'Formato de backup de plantillas RAG inválido' });
    }

    const templates = backup.data.knowledge_base;
    if (templates.length === 0) {
      return res.status(400).json({ error: 'El backup no contiene plantillas RAG' });
    }

    for (const t of templates) {
      if (!t.style_id || !t.style_name) {
        return res.status(400).json({ error: 'Cada plantilla debe tener style_id y style_name' });
      }
    }

    const replace = db.transaction(() => {
      db.exec('DELETE FROM knowledge_base');

      const columns = Object.keys(templates[0]);
      const placeholders = columns.map(() => '?').join(', ');
      const insertStmt = db.prepare(`INSERT INTO knowledge_base (${columns.join(', ')}) VALUES (${placeholders})`);

      for (const t of templates) {
        const values = columns.map(c => t[c] !== undefined ? t[c] : null);
        insertStmt.run(...values);
      }
    });

    replace();

    const updatedTemplates = db.prepare('SELECT * FROM knowledge_base ORDER BY created_at ASC').all();
    res.json({ success: true, message: `Se importaron ${templates.length} plantilla(s) RAG correctamente`, templates: updatedTemplates });
  } catch (error) {
    console.error('Error restoring RAG backup:', error);
    res.status(500).json({ error: 'Error al importar backup de plantillas RAG: ' + error.message });
  }
});

// GET /api/admin/rag-templates/:id - Obtener una plantilla completa
app.get('/api/admin/rag-templates/:id', adminMiddleware, (req, res) => {
  try {
    const template = db.prepare(`
      SELECT * FROM knowledge_base WHERE id = ?
    `).get(req.params.id);
    
    if (!template) {
      return res.status(404).json({ error: 'Plantilla no encontrada' });
    }
    
    // Parsear JSON fields antes de enviar
    const parsed = {
      ...template,
      theme_tags: JSON.parse(template.theme_tags || '[]'),
      color_palette: JSON.parse(template.color_palette || '{}'),
      typography_scale: JSON.parse(template.typography_scale || '{}'),
      layout_rules: JSON.parse(template.layout_rules || '{}'),
      modules_def: JSON.parse(template.modules_def || '{}'),
      base_cdns: JSON.parse(template.base_cdns || '[]'),
      js_dependencies: JSON.parse(template.js_dependencies || '[]'),
      animation_rules: JSON.parse(template.animation_rules || '{}'),
      variation_params: JSON.parse(template.variation_params || '{}')
    };
    
    res.json({ template: parsed });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/rag-templates - Crear nueva plantilla
app.post('/api/admin/rag-templates', adminMiddleware, (req, res) => {
  try {
    const {
      style_id, style_name, description, category, theme_tags,
      color_palette, typography_scale, layout_rules, modules_def,
      base_cdns, js_dependencies, animation_rules, variation_params,
      html_content
    } = req.body;
    
    // Validar required fields
    if (!style_id || !style_name || !category) {
      return res.status(400).json({ error: 'Faltan campos requeridos: style_id, style_name, category' });
    }

    const normalizedCat = normalizeCategory(category);

    const stmt = db.prepare(`
      INSERT INTO knowledge_base (
        style_id, style_name, description, category, theme_tags,
        color_palette, typography_scale, layout_rules, modules_def,
        base_cdns, js_dependencies, animation_rules, variation_params,
        html_content
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      style_id, style_name, description || '', normalizedCat,
      JSON.stringify(theme_tags || []),
      JSON.stringify(color_palette || {}),
      JSON.stringify(typography_scale || {}),
      JSON.stringify(layout_rules || {}),
      JSON.stringify(modules_def || {}),
      JSON.stringify(base_cdns || []),
      JSON.stringify(js_dependencies || []),
      JSON.stringify(animation_rules || {}),
      JSON.stringify(variation_params || {}),
      html_content || null
    );
    
    res.json({ success: true, id: result.lastInsertRowid });
  } catch (error) {
    if (error.message.includes('UNIQUE constraint')) {
      return res.status(400).json({ error: 'Ya existe una plantilla con ese style_id' });
    }
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/admin/rag-templates/:id - Actualizar plantilla (partial updates)
app.put('/api/admin/rag-templates/:id', adminMiddleware, (req, res) => {
  try {
    const body = req.body;
    const allowedFields = [
      'style_name', 'description', 'category', 'theme_tags',
      'color_palette', 'typography_scale', 'layout_rules', 'modules_def',
      'base_cdns', 'js_dependencies', 'animation_rules', 'variation_params',
      'is_active', 'html_content'
    ];
    const jsonFields = ['theme_tags', 'color_palette', 'typography_scale', 'layout_rules', 'modules_def', 'base_cdns', 'js_dependencies', 'animation_rules', 'variation_params'];

    const setClauses = [];
    const params = [];

    for (const field of allowedFields) {
      if (body[field] === undefined) continue;

      let value = body[field];

      if (field === 'category') {
        value = normalizeCategory(value);
      } else if (field === 'is_active') {
        value = value ? 1 : 0;
      } else if (jsonFields.includes(field)) {
        value = typeof value === 'string' ? value : JSON.stringify(value || (field === 'theme_tags' || field === 'base_cdns' || field === 'js_dependencies' ? [] : {}));
      }

      setClauses.push(`${field} = ?`);
      params.push(value);
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'No hay campos para actualizar' });
    }

    setClauses.push(`updated_at = datetime('now')`);
    params.push(req.params.id);

    db.prepare(`UPDATE knowledge_base SET ${setClauses.join(', ')} WHERE id = ?`).run(...params);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/admin/rag-templates/:id - Eliminar plantilla
app.delete('/api/admin/rag-templates/:id', adminMiddleware, (req, res) => {
  try {
    const result = db.prepare('DELETE FROM knowledge_base WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Plantilla no encontrada' });
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/rag-templates/upload - Subir template HTML y analizarlo con ragValidator
app.post('/api/admin/rag-templates/upload', adminMiddleware, ragUpload.single('htmlFile'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Archivo HTML es requerido (campo htmlFile)' });
    }

    const rawEventType = req.body.event_type || 'boda';
    const eventType = normalizeCategory(rawEventType);
    const filename = req.file.originalname;
    const htmlContent = req.file.buffer.toString('utf8');

    const analysis = analyzeTemplate(htmlContent, eventType);

    const styleId = filename
      .toLowerCase()
      .replace(/\.html$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const styleName = analysis.description
      ? analysis.description.split('.')[0].substring(0, 80)
      : filename.replace(/\.html$/i, '');

    const requiredTags = REQUIRED_TAGS[eventType] || [];

    const stmt = db.prepare(`
      INSERT INTO knowledge_base (
        style_id, style_name, description, category,
        filename, ui_elements, colors, required_tags, html_size,
        html_content, is_active, theme_tags, color_palette
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    const result = stmt.run(
      styleId,
      styleName,
      analysis.description || '',
      eventType,
      filename,
      JSON.stringify(analysis.ui_elements),
      JSON.stringify(analysis.colors),
      JSON.stringify(requiredTags),
      htmlContent.length,
      htmlContent,
      JSON.stringify(analysis.theme_tags || []),
      JSON.stringify(analysis.color_palette || {})
    );

    const response = {
      success: true,
      id: result.lastInsertRowid,
      html_content: htmlContent,
      analysis
    };

    if (analysis.found_tags.length === 0) {
      response.warning = 'Template sin data-gemini-id. No será editable en el editor visual.';
    }

    res.json(response);
  } catch (error) {
    if (error.message && error.message.includes('UNIQUE constraint')) {
      return res.status(400).json({ error: 'Ya existe una plantilla con ese style_id (filename)' });
    }
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/rag-templates/analyze - Analizar HTML y convertir a RAG usando LLM
app.post('/api/admin/rag-templates/analyze', adminMiddleware, async (req, res) => {
  try {
    const { html, style_name } = req.body;
    
    if (!html) {
      return res.status(400).json({ error: 'HTML es requerido' });
    }

    const stripBase64Images = (rawHtml) => {
      let cleaned = rawHtml.replace(/<img\s([^>]*?)src=["']data:image\/[^"']+["']([^>]*?)\/?>/gi, (match, before, after) => {
        const alt = (match.match(/alt=["']([^"']*)["']/i) || [])[1];
        const width = (match.match(/width=["']([^"']*)["']/i) || [])[1];
        const height = (match.match(/height=["']([^"']*)["']/i) || [])[1];
        const cls = (match.match(/class=["']([^"']*)["']/i) || [])[1];
        const isSelfClosing = match.trimEnd().endsWith('/>');
        let placeholder = '<img';
        if (cls) placeholder += ` class="${cls}"`;
        if (alt) placeholder += ` alt="${alt}"`;
        if (width) placeholder += ` width="${width}"`;
        if (height) placeholder += ` height="${height}"`;
        placeholder += ' src="[IMAGE]"';
        const leftover = after.replace(/src=["']data:image[^"']+["']/i, '').trim();
        if (leftover) placeholder += ' ' + leftover;
        placeholder = placeholder.replace(/\s+/g, ' ');
        placeholder += isSelfClosing ? ' />' : '>';
        return placeholder;
      });
      cleaned = cleaned.replace(/url\(["']?data:image\/[^"')]+["']?\)/gi, 'url([BG_IMAGE])');
      cleaned = cleaned.replace(/src=["']data:[^"']+["']/gi, 'src="[MEDIA]"');
      return cleaned;
    };

    const htmlClean = stripBase64Images(html);

    // 1. Quick regex extraction as baseline
    const cdnMatches = htmlClean.match(/src="(https:\/\/cdn[^"]+)"/g) || [];
    const regexCdns = [...new Set(cdnMatches.map(m => {
      const url = m.replace(/src="/, '').replace(/"/, '');
      if (url.includes('tailwindcss')) return 'tailwindcss';
      if (url.includes('gsap')) return 'gsap';
      if (url.includes('scrolltrigger')) return 'scrolltrigger';
      if (url.includes('three')) return 'three';
      if (url.includes('iconify')) return 'iconify';
      if (url.includes('animejs')) return 'animejs';
      if (url.includes('tsparticles')) return 'tsparticles';
      return null;
    }).filter(Boolean))];
    
    const colorMatches = htmlClean.match(/#[0-9A-Fa-f]{3,8}|rgb\([^)]+\)/g) || [];
    const regexColors = [...new Set(colorMatches)].slice(0, 15);
    
    const fontMatches = htmlClean.match(/family=([^:&"']+)/g) || [];
    const regexFonts = fontMatches.map(m => m.replace('family=', '').replace(/:/g, '').replace(/\+/g, ' '));
    
    // 2. Try LLM-based extraction
    const config = db.prepare('SELECT * FROM admin_config WHERE id = 1').get();
    let llmAnalysis = null;
    
    if (config && config.html_google_api_key) {
      try {
        const analyzePrompt = `You are an expert web designer analyzing HTML invitation code to extract a RAG (Retrieval-Augmented Generation) template. Analyze the following HTML code and extract ALL design properties.

Return ONLY a valid JSON object with these exact fields (no markdown, no code fences, no explanation):

{
  "style_id": "kebab-case-id-for-this-style",
  "style_name": "Human-readable style name",
  "description": "A vivid 1-2 sentence description of the visual style and aesthetic of this invitation",
  "category": "One of: boda, xv-años, cumpleaños, bautizo, comunion, baby-shower, otro",
  "theme_tags": ["tag1", "tag2", "tag3"],
  "color_palette": {
    "bg_primary": "#hex",
    "bg_secondary": "#hex",
    "bg_accent": "#hex",
    "accent": "#hex",
    "text": "#hex",
    "text_secondary": "#hex"
  },
  "typography_scale": {
    "display": "Font name for headings",
    "ui": "Font name for body/UI text"
  },
  "layout_rules": {
    "grid": "CSS grid approach used",
    "approach": "Overall layout strategy description",
    "negative_space": "Tailwind spacing pattern like py-24 py-28"
  },
  "modules_def": {
    "portada": {"layout": "layout type", "visual": "visual effect"},
    "countdown": {"layout": "layout type", "type": "timer type"},
    "itinerario": {"layout": "layout type"},
    "ubicacion": {"layout": "layout type"},
    "padrinos": {"layout": "layout type"},
    "padres": {"layout": "layout type"}
  },
  "base_cdns": ["tailwindcss", "iconify"],
  "js_dependencies": ["gsap", "scrolltrigger"],
  "animation_rules": {
    "scroll_reveal": true/false,
    "parallax": true/false,
    "hover_animations": true/false,
    "keyframe_animations": true/false,
    "description": "Brief description of animation style"
  },
  "variation_params": {
    "layouts": ["list of layout variations possible"],
    "animations": ["list of animation variations possible"],
    "color_variations": ["description of how colors can vary"]
  }
}

Be thorough and specific. Extract actual colors, fonts, and patterns from the HTML. Infer the category from the content. Generate meaningful theme tags. Describe the layout approach and animation patterns precisely.

HTML to analyze (base64 images stripped to save tokens):
${htmlClean.substring(0, 30000)}`;

        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${config.html_google_model || 'gemini-2.0-flash'}:generateContent`;
        
        const httpsAgent = new (await import('https')).Agent({ rejectUnauthorized: false });
        const llmResponse = await fetch(geminiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': config.html_google_api_key
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: analyzePrompt }] }],
            generationConfig: {
              temperature: 0.2,
              topP: 0.8,
              maxOutputTokens: 4096
            }
          })
        });

        if (llmResponse.ok) {
          const llmData = await llmResponse.json();
          const llmText = llmData.candidates?.[0]?.content?.parts?.[0]?.text || '';
          
          const jsonMatch = llmText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            llmAnalysis = JSON.parse(jsonMatch[0]);
            console.log('[RAG ANALYZE] LLM extraction successful');
          }
        } else {
          const errBody = await llmResponse.text();
          console.log('[RAG ANALYZE] LLM call failed, using regex fallback:', llmResponse.status, errBody.substring(0, 200));
        }
      } catch (llmError) {
        console.error('[RAG ANALYZE] LLM error, using regex fallback:', llmError.message);
      }
    } else {
      console.log('[RAG ANALYZE] No Gemini API key configured, using regex extraction only');
    }
    
    // 3. Build final analysis: LLM takes priority, regex fills gaps
    const analysis = {
      style_id: llmAnalysis?.style_id || style_name?.toLowerCase().replace(/\s+/g, '-') || 'auto-detected',
      style_name: llmAnalysis?.style_name || style_name || '',
      description: llmAnalysis?.description || '',
      category: llmAnalysis?.category || 'otro',
      theme_tags: llmAnalysis?.theme_tags || [],
      color_palette: llmAnalysis?.color_palette || (() => {
        const cp = {};
        regexColors.forEach((c, i) => { cp[`color_${i + 1}`] = c; });
        return cp;
      })(),
      typography_scale: llmAnalysis?.typography_scale || {
        display: regexFonts[0] || 'default',
        ui: regexFonts[1] || 'default'
      },
      layout_rules: llmAnalysis?.layout_rules || {
        grid: html.includes('grid-cols') ? 'CSS Grid' : html.includes('flex') ? 'Flexbox' : 'Block',
        approach: 'Extracted from HTML structure',
        negative_space: 'py-16'
      },
      modules_def: llmAnalysis?.modules_def || (() => {
        const modulePatterns = {
          portada: /data-gemini-id="portada|id="portada"/,
          padres: /data-gemini-id="padres|id="padres"/,
          countdown: /data-gemini-id="countdown|id="countdown"/,
          itinerario: /data-gemini-id="itinerario|data-gemini-id="info-evento"/,
          ubicacion: /data-gemini-id="ubicacion|data-gemini-id="venue"/,
          padrinos: /data-gemini-id="padrinos|id="padrinos"/,
          corte: /data-gemini-id="corte|data-gemini-id="galeria"/,
          vestimenta: /data-gemini-id="vestimenta|id="dress-code"/,
          regalos: /data-gemini-id="regalos|id="regalos"/,
          confirmacion: /data-gemini-id="confirmacion|id="rsvp"/
        };
        const md = {};
        Object.entries(modulePatterns).forEach(([modName, pattern]) => {
          if (pattern.test(html)) {
            md[modName] = {
              detected: true,
              layout_type: html.includes('grid') ? 'grid' : html.includes('flex') ? 'flex' : 'block'
            };
          }
        });
        return md;
      })(),
      base_cdns: llmAnalysis?.base_cdns || regexCdns.length > 0 ? regexCdns : ['tailwindcss'],
      js_dependencies: llmAnalysis?.js_dependencies || [],
      animation_rules: llmAnalysis?.animation_rules || {
        has_keyframes: /@keyframes/.test(html),
        has_transitions: /transition:/.test(html),
        has_scroll_reveal: /IntersectionObserver|reveal/.test(html),
        has_parallax: /transform: translateY/.test(html)
      },
      variation_params: llmAnalysis?.variation_params || {
        uses_grid: html.includes('grid-cols'),
        uses_flex: html.includes('flex '),
        uses_masonry: html.includes('columns-'),
        uses_absolute: html.includes('absolute')
      }
    };
    
    res.json({ analysis });
  } catch (error) {
    console.error('[RAG ANALYZE] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/rag/query - Query público para buscar plantillas
app.get('/api/rag/query', (req, res) => {
  try {
    const { category, theme, limit = 3 } = req.query;
    
    let query = 'SELECT * FROM knowledge_base WHERE is_active = 1';
    const params = [];
    
    if (category) {
      query += ' AND category = ?';
      params.push(category);
    }
    
    if (theme) {
      query += ' AND (theme_tags LIKE ? OR description LIKE ?)';
      params.push(`%"${theme}"%`);
      params.push(`%${theme}%`);
    }
    
    query += ' ORDER BY RANDOM() LIMIT ?';
    params.push(parseInt(limit) || 3);
    
    const templates = db.prepare(query).all(...params);
    
    // Parsear JSON
    const parsed = templates.map(t => ({
      ...t,
      theme_tags: JSON.parse(t.theme_tags || '[]'),
      color_palette: JSON.parse(t.color_palette || '{}'),
      modules_def: JSON.parse(t.modules_def || '{}'),
      base_cdns: JSON.parse(t.base_cdns || '[]')
    }));
    
    res.json({ templates: parsed });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== FIN RAG ENDPOINTS ====================

// ==================== RAG MODULAR ENDPOINTS (PIEZAS) ====================

// GET /api/admin/rag-modules - Listar todos los módulos
app.get('/api/admin/rag-modules', adminMiddleware, (req, res) => {
  try {
    const { module_type, category, is_active } = req.query;
    
    let query = `
      SELECT id, module_id, module_type, style_name, description, tags, 
             descripcion_larga, theme_tags, color_palette, css_variables,
             has_memory_attributes, memory_sources, is_active, category,
             filename, html_size, created_at, updated_at
      FROM knowledge_base_modules 
      WHERE 1=1
    `;
    const params = [];
    
    if (module_type) {
      query += ' AND module_type = ?';
      params.push(module_type);
    }
    if (category && category !== 'general') {
      query += ' AND category = ?';
      params.push(category);
    }
    if (is_active !== undefined) {
      query += ' AND is_active = ?';
      params.push(parseInt(is_active));
    }
    
    query += ' ORDER BY created_at DESC';
    
    const modules = db.prepare(query).all(...params);

    // Parsear JSON fields — NUNCA crudos: una sola fila con texto no-JSON en
    // alguna columna (imports manuales, uploads antiguos) tiraba el listado
    // entero con "Unexpected token ..." y el admin quedaba en 0 módulos.
    // OJO: descripcion_larga es un campo de TEXTO legítimo (los sets traen la
    // descripción en plano, p.ej. "Portada amanecer en las montañas…"), NO se
    // parsea: si viene entrecomillada como JSON se desenvuelve, si no se
    // entrega tal cual.
    const safeParse = (raw, fb) => {
      if (raw == null || raw === '') return fb;
      if (typeof raw === 'object') return raw;
      try { return JSON.parse(raw); } catch { return fb; }
    };
    const textoDescripcion = (raw) => {
      if (raw == null || raw === '') return '';
      const t = String(raw);
      if (t.startsWith('"')) { try { return JSON.parse(t); } catch { /* plano */ } }
      return t;
    };
    const parsed = modules.map(m => ({
      ...m,
      tags: safeParse(m.tags, []),
      descripcion_larga: textoDescripcion(m.descripcion_larga),
      theme_tags: safeParse(m.theme_tags, []),
      color_palette: safeParse(m.color_palette, {}),
      css_variables: safeParse(m.css_variables, {}),
      memory_sources: safeParse(m.memory_sources, {})
    }));
    
    res.json({ modules: parsed });
  } catch (error) {
    console.error('[RAG-MODULES LIST] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/rag-modules/backup - Exportar TODOS los módulos a JSON
// Importante: debe ir antes que GET /:id para que Express no matchee "backup" como :id
app.get('/api/admin/rag-modules/backup', adminMiddleware, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT module_id, module_type, style_name, description,
             tags, descripcion_larga, theme_tags, color_palette,
             css_variables, has_memory_attributes, memory_sources,
             html_content, is_active, category, filename, html_size
      FROM knowledge_base_modules
      ORDER BY created_at ASC
    `).all();

    const backup = {
      version: '1.0',
      exported_at: new Date().toISOString(),
      data: { modules: rows }
    };
    const dateStamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="rag-modules-backup-${dateStamp}.json"`);
    res.json(backup);
  } catch (error) {
    console.error('[RAG-MODULES BACKUP GET] Error:', error);
    res.status(500).json({ error: 'Error al exportar módulos' });
  }
});

// POST /api/admin/rag-modules/backup - Restaurar/reemplazar módulos desde JSON
app.post('/api/admin/rag-modules/backup', adminMiddleware, (req, res) => {
  try {
    const body = req.body || {};

    // Validar shape del backup
    if (!body.version || !body.data || !Array.isArray(body.data.modules)) {
      return res.status(400).json({ error: 'Formato de backup inválido: se espera { version, data: { modules: [] } }' });
    }
    const modules = body.data.modules;
    if (modules.length === 0) {
      return res.status(400).json({ error: 'El backup no contiene módulos a importar' });
    }

    // Validar campos obligatorios (4 NOT NULL del schema)
    const REQUIRED = ['module_id', 'module_type', 'style_name', 'html_content'];
    const valid = [];
    const skipped = [];
    for (const m of modules) {
      const missing = REQUIRED.filter((f) => !m[f] && m[f] !== 0);
      if (missing.length > 0) {
        skipped.push({ module_id: m.module_id || '(sin id)', missing });
        continue;
      }
      valid.push(m);
    }
    if (valid.length === 0) {
      return res.status(400).json({ error: 'Ningún módulo pasó la validación', skipped });
    }

    // Columnas a insertar (mismo orden que el SELECT del backup)
    const INSERT_COLUMNS = [
      'module_id', 'module_type', 'style_name', 'description',
      'tags', 'descripcion_larga', 'theme_tags', 'color_palette',
      'css_variables', 'has_memory_attributes', 'memory_sources',
      'html_content', 'is_active', 'category', 'filename', 'html_size'
    ];
    const placeholders = INSERT_COLUMNS.map(() => '?').join(', ');

    // Reemplazo atómico: DELETE + INSERT en transacción con FKs desactivados
    // El FK knowledge_base_modules_usage.module_id -> knowledge_base_modules.id
    // haría fallar el DELETE si hay registros de uso; por eso se desactiva temporalmente.
    db.pragma('foreign_keys = OFF');
    const txn = db.transaction(() => {
      db.exec('DELETE FROM knowledge_base_modules');
      const insertStmt = db.prepare(
        `INSERT INTO knowledge_base_modules (${INSERT_COLUMNS.join(', ')}) VALUES (${placeholders})`
      );
      for (const m of valid) {
        const values = INSERT_COLUMNS.map((c) => (m[c] !== undefined ? m[c] : null));
        insertStmt.run(...values);
      }
    });
    try {
      txn();
    } finally {
      db.pragma('foreign_keys = ON');
    }

    const total = db.prepare('SELECT COUNT(*) as n FROM knowledge_base_modules').get().n;
    return res.json({
      success: true,
      message: `Se importaron ${valid.length} módulo(s) correctamente`,
      imported: valid.length,
      skipped,
      total
    });
  } catch (error) {
    console.error('[RAG-MODULES BACKUP POST] Error:', error);
    return res.status(500).json({ error: 'Error al restaurar módulos' });
  }
});

// GET /api/admin/rag-modules/:id - Obtener un módulo completo
app.get('/api/admin/rag-modules/:id', adminMiddleware, (req, res) => {
  try {
    const module = db.prepare(`
      SELECT * FROM knowledge_base_modules WHERE id = ?
    `).get(req.params.id);
    
    if (!module) {
      return res.status(404).json({ error: 'Módulo no encontrado' });
    }
    
    // Parsear JSON fields
    const parsed = {
      ...module,
      tags: JSON.parse(module.tags || '[]'),
      descripcion_larga: JSON.parse(module.descripcion_larga || ''),
      theme_tags: JSON.parse(module.theme_tags || []),
      color_palette: JSON.parse(module.color_palette || {}),
      css_variables: JSON.parse(module.css_variables || {}),
      memory_sources: JSON.parse(module.memory_sources || {})
    };
    
    res.json({ module: parsed });
  } catch (error) {
    console.error('[RAG-MODULES GET] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/rag-modules/:id/preview - Obtener HTML para preview del módulo
app.get('/api/admin/rag-modules/:id/preview', adminMiddleware, (req, res) => {
  try {
    const row = db.prepare(`
      SELECT html_content, module_type, style_name 
      FROM knowledge_base_modules 
      WHERE id = ?
    `).get(req.params.id);
    
    if (!row) {
      return res.status(404).json({ error: 'Módulo no encontrado' });
    }
    
    res.json({
      success: true,
      html_content: row.html_content,
      module_type: row.module_type,
      style_name: row.style_name
    });
  } catch (error) {
    console.error('[RAG-MODULES PREVIEW] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/rag-modules - Crear módulo manualmente
app.post('/api/admin/rag-modules', adminMiddleware, (req, res) => {
  try {
    const {
      module_id, module_type, style_name, description,
      tags, descripcion_larga, theme_tags, color_palette,
      css_variables, html_content, category, is_active
    } = req.body;
    
    // Validar required fields. module_type puede venir en el body O en el
    // <script> moduleMetadata.tipo del html_content. Si esta ausente en
    // ambos, error.
    if (!module_id || !style_name || !html_content) {
      return res.status(400).json({ error: 'Faltan campos requeridos: module_id, style_name, html_content' });
    }

    // Resolver module_type final: body > moduleMetadata.tipo del HTML > split del
    // data-gemini-id. El endpoint manual sigue exigiendo uno de los tipos
    // conocidos (whitelist) para evitar filas invalidas.
    const meta = extractModuleMetadata(html_content);
    let resolvedModuleType = module_type || meta.module_type || null;
    if (!resolvedModuleType) {
      return res.status(400).json({
        error: `No se pudo determinar module_type. Provealo en el body, en moduleMetadata.tipo dentro del <script>, o con un data-gemini-id con prefijo valido. Tipos conocidos: ${KNOWN_MODULE_TYPES.join(', ')}`
      });
    }
    if (!KNOWN_MODULE_TYPES.includes(resolvedModuleType)) {
      return res.status(400).json({ error: `module_type "${resolvedModuleType}" no es válido. Tipos conocidos: ${KNOWN_MODULE_TYPES.join(', ')}` });
    }
    const hasMemory = meta.has_memory_attributes ? 1 : 0;
    const memSources = JSON.stringify(meta.memory_sources || {});
    
    const normalizedCat = category || 'general';
    
    const stmt = db.prepare(`
      INSERT INTO knowledge_base_modules (
        module_id, module_type, style_name, description,
        tags, descripcion_larga, theme_tags, color_palette,
        css_variables, has_memory_attributes, memory_sources,
        html_content, category, is_active, html_size
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    const result = stmt.run(
      module_id,
      resolvedModuleType,
      style_name,
      description || meta.module_metadata.descripcion || '',
      typeof tags === 'string' ? tags : JSON.stringify(tags || meta.module_metadata.tags || []),
      typeof descripcion_larga === 'string' ? descripcion_larga : JSON.stringify(descripcion_larga || meta.module_metadata.descripcion || ''),
      typeof theme_tags === 'string' ? theme_tags : JSON.stringify(theme_tags || meta.theme_tags || []),
      typeof color_palette === 'string' ? color_palette : JSON.stringify(color_palette || meta.color_palette || {}),
      typeof css_variables === 'string' ? css_variables : JSON.stringify(css_variables || meta.css_variables || {}),
      hasMemory,
      memSources,
      html_content,
      normalizedCat,
      is_active !== undefined ? (is_active ? 1 : 0) : 1,
      Buffer.byteLength(html_content, 'utf8')
    );
    
    res.json({ success: true, id: result.lastInsertRowid, module_type: resolvedModuleType });
  } catch (error) {
    if (error.message.includes('UNIQUE constraint')) {
      return res.status(400).json({ error: 'Ya existe un módulo con ese module_id' });
    }
    console.error('[RAG-MODULES CREATE] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/admin/rag-modules/:id - Actualizar módulo
app.put('/api/admin/rag-modules/:id', adminMiddleware, (req, res) => {
  try {
    const body = req.body;
    const allowedFields = [
      'style_name', 'description', 'module_type', 'category',
      'tags', 'descripcion_larga', 'theme_tags', 'color_palette',
      'css_variables', 'html_content', 'is_active'
    ];
    const jsonFields = ['tags', 'descripcion_larga', 'theme_tags', 'color_palette', 'css_variables'];
    
    const setClauses = [];
    const params = [];
    
    for (const field of allowedFields) {
      if (body[field] === undefined) continue;
      
      let value = body[field];
      
      if (field === 'is_active') {
        value = value ? 1 : 0;
      } else if (jsonFields.includes(field)) {
        value = typeof value === 'string' ? value : JSON.stringify(value);
      }
      
      if (field === 'html_content') {
        const meta = extractModuleMetadata(value);
        setClauses.push('html_size = ?');
        params.push(Buffer.byteLength(value, 'utf8'));
        setClauses.push('has_memory_attributes = ?');
        params.push(meta.has_memory_attributes ? 1 : 0);
        setClauses.push('memory_sources = ?');
        params.push(JSON.stringify(meta.memory_sources || {}));
      }
      
      setClauses.push(`${field} = ?`);
      params.push(value);
    }
    
    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'No hay campos para actualizar' });
    }
    
    setClauses.push('updated_at = datetime(\'now\')');
    params.push(req.params.id);
    
    db.prepare(`UPDATE knowledge_base_modules SET ${setClauses.join(', ')} WHERE id = ?`).run(...params);
    res.json({ success: true });
  } catch (error) {
    console.error('[RAG-MODULES UPDATE] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/admin/rag-modules/:id - Eliminar módulo
app.delete('/api/admin/rag-modules/:id', adminMiddleware, (req, res) => {
  try {
    const result = db.prepare('DELETE FROM knowledge_base_modules WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Módulo no encontrado' });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('[RAG-MODULES DELETE] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/rag-modules/upload - Subir módulo HTML individual y analizarlo
app.post('/api/admin/rag-modules/upload', adminMiddleware, ragUpload.single('htmlFile'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Archivo HTML es requerido (campo htmlFile)' });
    }
    const deps = { db, analyzeModule, generateModuleIdFromFilename, generateStyleName, KNOWN_MODULE_TYPES };
    const result = processModuleUploadFile(deps, req.file.originalname, req.file.buffer.toString('utf8'), req.body.module_type || null);
    res.json(result);
  } catch (error) {
    if (error.payload) return res.status(error.status || 400).json(error.payload);
    if (error.message && error.message.includes('UNIQUE constraint')) {
      return res.status(400).json({ error: 'Ya existe un módulo con ese module_id' });
    }
    console.error('[RAG-MODULES UPLOAD] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/rag-modules/upload-bulk - SUBIDA MASIVA: 1..200 archivos .html
// en un solo request (drag & drop del admin en Módulos RAG). Cada archivo se
// procesa de forma independiente: un archivo inválido NO aborta el lote.
app.post('/api/admin/rag-modules/upload-bulk', adminMiddleware, ragUpload.array('htmlFiles', 200), (req, res) => {
  const files = Array.isArray(req.files) ? req.files : [];
  if (files.length === 0) {
    return res.status(400).json({ error: 'Se requiere al menos un archivo .html (campo htmlFiles)' });
  }

  const deps = { db, analyzeModule, generateModuleIdFromFilename, generateStyleName, KNOWN_MODULE_TYPES };
  const results = [];
  let ok = 0, failed = 0, renamed = 0;

  for (const file of files) {
    const filename = file.originalname;
    try {
      const r = processModuleUploadFile(deps, filename, file.buffer.toString('utf8'), req.body.module_type || null);
      results.push({ filename, ok: true, module_id: r.module_id, renamed_from: r.renamed_from, module_type: r.module_type });
      ok++;
      if (r.renamed_from) renamed++;
    } catch (error) {
      const payload = error.payload || {};
      const msg = payload.error || error.message || 'Error desconocido';
      results.push({
        filename,
        ok: false,
        error: msg,
        duplicate: /ya existen|Ya existe/.test(msg) || payload.duplicate === true ? true : undefined,
        validation: payload.validation || null
      });
      failed++;
    }
  }

  console.log(`[RAG-BULK] ${files.length} archivo(s): ${ok} ok, ${failed} fallidos, ${renamed} renombrados`);
  res.json({ total: files.length, ok, failed, renamed, results });
});

// POST /api/admin/rag-modules/analyze - Analizar HTML de módulo con ragModuleValidator (con LLM fallback)
app.post('/api/admin/rag-modules/analyze', adminMiddleware, async (req, res) => {
  try {
    const { html, module_type } = req.body;
    
    if (!html) {
      return res.status(400).json({ error: 'HTML es requerido' });
    }

    // Helper local para sanear base64 (mismo patrón que rag-templates/analyze)
    const stripBase64Images = (rawHtml) => {
      let cleaned = rawHtml.replace(/<img\s([^>]*?)src=["']data:image\/[^"']+["']([^>]*?)\/?>/gi, (match, before, after) => {
        const alt = (match.match(/alt=["']([^"']*)["']/i) || [])[1];
        const width = (match.match(/width=["']([^"']*)["']/i) || [])[1];
        const height = (match.match(/height=["']([^"']*)["']/i) || [])[1];
        const cls = (match.match(/class=["']([^"']*)["']/i) || [])[1];
        const isSelfClosing = match.trimEnd().endsWith('/>');
        let placeholder = '<img';
        if (cls) placeholder += ` class="${cls}"`;
        if (alt) placeholder += ` alt="${alt}"`;
        if (width) placeholder += ` width="${width}"`;
        if (height) placeholder += ` height="${height}"`;
        placeholder += ' src="[IMAGE]"';
        const leftover = after.replace(/src=["']data:image[^"']+["']/i, '').trim();
        if (leftover) placeholder += ' ' + leftover;
        placeholder = placeholder.replace(/\s+/g, ' ');
        placeholder += isSelfClosing ? ' />' : '>';
        return placeholder;
      });
      cleaned = cleaned.replace(/url\(["']?data:image\/[^"')]+["']?\)/gi, 'url([BG_IMAGE])');
      cleaned = cleaned.replace(/src=["']data:[^"']+["']/gi, 'src="[MEDIA]"');
      return cleaned;
    };
    
    // 1. Regex extraction (baseline) usando ragModuleValidator.
    // Si el HTML declara moduleMetadata.tipo, regexAnalysis.module_type ya
    // toma ese valor (si es valido) antes que el split del data-gemini-id.
    const regexAnalysis = analyzeModule(html, module_type);
    const declaredTipo = regexAnalysis.metadata?.module_metadata?.tipo || null;
    const declaredTipoNormalized = declaredTipo ? normalizeModuleType(declaredTipo) : null;

    // 2. Intento de extracción con LLM (Gemini) si hay API key configurada
    const config = db.prepare('SELECT * FROM admin_config WHERE id = 1').get();
    let llmAnalysis = null;

    if (config && config.html_google_api_key) {
      try {
        const htmlClean = stripBase64Images(html);

        const declaredHint = declaredTipoNormalized
          ? `\nIMPORTANT: the embedded <script> already declares moduleMetadata.tipo = "${declaredTipoNormalized}". If this is a valid type from the list below, USE IT as module_type. Only override it if the HTML clearly contradicts that (e.g. the markers and content match a different module type).`
          : '';

        const modulePrompt = `You are an expert web designer analyzing an HTML MODULE (a single reusable piece of a digital invitation) to extract its RAG (Retrieval-Augmented Generation) metadata. This is NOT a full invitation template; it is ONE module (e.g. portada, padres, ubicacion, countdown).

Analyze the following HTML code and extract ALL module properties.

Return ONLY a valid JSON object with these exact fields (no markdown, no code fences, no explanation):

{
  "module_id": "kebab-case-id-from-data-gemini-id-or-generated-from-content",
  "module_type": "One of: portada, padres, ubicacion, itinerario, confirmacion, detalles, countdown, padrinos, corte, galeria, regalos, vestimenta, hospedaje, transporte, music, quotes, mensaje, pascar, mensaje_padres, gracias",
  "style_name": "Human-readable name for this module variant (max 80 chars)",
  "description": "A vivid 1-2 sentence description of what this module does visually",
  "tags": ["tag1", "tag2", "tag3"],
  "theme_tags": ["elegant", "modern", "romantico", "animado", ...],
  "color_palette": {
    "bg_primary": "#hex",
    "bg_secondary": "#hex",
    "accent": "#hex",
    "text": "#hex",
    "text_secondary": "#hex"
  },
  "css_variables": {
    "--var-name": "value"
  },
  "has_memory_attributes": true/false,
  "memory_sources": {
    "generated": 0,
    "library": 0
  }
}

Rules:
- Detect data-gemini-id attribute to derive module_id and module_type (module_type is the part before the first hyphen, e.g. "portada-nombre" → "portada").
- If the <script> contains moduleMetadata.tipo, USE that value as module_type when it is in the valid list above (the file author explicitly declares the type).${declaredHint}
- memory_attributes: true if any element in the module has memory_type, memory_usage, or memory_source attributes.
- memory_sources: count occurrences of memory_source="generated" and memory_source="library" across all elements (including descendants of elements with memory_source inherited).
- theme_tags: extract from font families, CSS techniques (glassmorphism, gradients, animations), and visual style. Use Spanish tags like: elegante, moderno, romantico, impactante, glassmorphism, gradientes, animado, cinematografico.
- color_palette: extract actual hex/rgb values used in CSS variables or inline styles. Map to canonical keys when possible.
- css_variables: extract all CSS custom properties (--xxx) declared in <style> blocks of the module.
- description and tags should reflect the module purpose (e.g. "portada with countdown", "ubicacion with map placeholder").
- If data-gemini-id is missing, generate a meaningful module_id based on the module_type and content.

HTML to analyze (base64 images stripped to save tokens):
${htmlClean.substring(0, 30000)}`;

        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${config.html_google_model || 'gemini-2.0-flash'}:generateContent`;
        
        const httpsAgent = new (await import('https')).Agent({ rejectUnauthorized: false });
        const llmResponse = await fetch(geminiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': config.html_google_api_key
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: modulePrompt }] }],
            generationConfig: {
              temperature: 0.2,
              topP: 0.8,
              maxOutputTokens: 4096
            }
          })
        });

        if (llmResponse.ok) {
          const llmData = await llmResponse.json();
          const llmText = llmData.candidates?.[0]?.content?.parts?.[0]?.text || '';
          
          const jsonMatch = llmText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            llmAnalysis = JSON.parse(jsonMatch[0]);
            console.log('[RAG-MODULE ANALYZE] LLM extraction successful');
          }
        } else {
          const errBody = await llmResponse.text();
          console.log('[RAG-MODULE ANALYZE] LLM call failed, using regex fallback:', llmResponse.status, errBody.substring(0, 200));
        }
      } catch (llmError) {
        console.error('[RAG-MODULE ANALYZE] LLM error, using regex fallback:', llmError.message);
      }
    } else {
      console.log('[RAG-MODULE ANALYZE] No Gemini API key configured, using regex extraction only');
    }

    // 3. Construir análisis final: LLM tiene prioridad, regex llena los huecos
    const analysis = {
      module_id: llmAnalysis?.module_id || regexAnalysis.module_id,
      module_type: llmAnalysis?.module_type || regexAnalysis.module_type || module_type || null,
      style_name: llmAnalysis?.style_name || regexAnalysis.style_name,
      description: llmAnalysis?.description || regexAnalysis.description,
      tags: Array.isArray(llmAnalysis?.tags) ? llmAnalysis.tags : JSON.parse(regexAnalysis.tags),
      descripcion_larga: JSON.parse(regexAnalysis.descripcion_larga),
      theme_tags: Array.isArray(llmAnalysis?.theme_tags) ? llmAnalysis.theme_tags : JSON.parse(regexAnalysis.theme_tags),
      color_palette: (llmAnalysis?.color_palette && typeof llmAnalysis.color_palette === 'object') 
        ? llmAnalysis.color_palette 
        : JSON.parse(regexAnalysis.color_palette),
      css_variables: (llmAnalysis?.css_variables && typeof llmAnalysis.css_variables === 'object')
        ? llmAnalysis.css_variables
        : JSON.parse(regexAnalysis.css_variables),
      has_memory_attributes: typeof llmAnalysis?.has_memory_attributes === 'boolean'
        ? (llmAnalysis.has_memory_attributes ? 1 : 0)
        : regexAnalysis.has_memory_attributes,
      memory_sources: (llmAnalysis?.memory_sources && typeof llmAnalysis.memory_sources === 'object')
        ? llmAnalysis.memory_sources
        : JSON.parse(regexAnalysis.memory_sources),
      html_size: regexAnalysis.html_size,
      is_valid: regexAnalysis.is_valid,
      errors: regexAnalysis.errors,
      warnings: regexAnalysis.warnings,
      metadata: regexAnalysis.metadata,
      llm_used: llmAnalysis !== null
    };
    
    res.json({
      success: true,
      analysis
    });
  } catch (error) {
    console.error('[RAG-MODULES ANALYZE] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/rag/modules/query - Query público para buscar módulos por tipo y tags
app.get('/api/rag/modules/query', (req, res) => {
  try {
    const { module_type, tags, category, limit = 5 } = req.query;
    
    if (!module_type) {
      return res.status(400).json({ error: 'module_type es requerido (ej: portada, padres, ubicacion)' });
    }
    
    let query = `
      SELECT id, module_id, module_type, style_name, description, tags,
             theme_tags, color_palette, css_variables, memory_sources,
             category, html_size
      FROM knowledge_base_modules 
      WHERE is_active = 1 AND module_type = ?
    `;
    const params = [module_type];
    
    if (category && category !== 'general') {
      query += ' AND category = ?';
      params.push(category);
    }
    
    if (tags) {
      // Buscar módulos que tengan al menos uno de los tags solicitados
      const tagList = tags.split(',').map(t => t.trim());
      // Construir condiciones OR para cada tag
      const tagConditions = tagList.map(() => 'tags LIKE ?').join(' OR ');
      query += ` AND (${tagConditions})`;
      tagList.forEach(tag => {
        params.push(`%"${tag}"%`);
      });
    }
    
    query += ' ORDER BY RANDOM() LIMIT ?';
    params.push(parseInt(limit) || 5);
    
    const modules = db.prepare(query).all(...params);
    
    // Parsear JSON
    const parsed = modules.map(m => ({
      ...m,
      tags: JSON.parse(m.tags || '[]'),
      theme_tags: JSON.parse(m.theme_tags || []),
      color_palette: JSON.parse(m.color_palette || {}),
      css_variables: JSON.parse(m.css_variables || {}),
      memory_sources: JSON.parse(m.memory_sources || {})
    }));
    
    res.json({ modules: parsed });
  } catch (error) {
    console.error('[RAG-MODULES QUERY] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// ==================== FIN RAG MODULAR ENDPOINTS ====================
