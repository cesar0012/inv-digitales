// Prueba: el plan que recibe un cliente es el que está en la lista de planes
// del administrador, con los créditos ahí configurados. Usa un "Laravel" falso
// en local (no sale a internet) y el servidor real con una copia temporal de la
// base de datos.
//
// El caso real: el administrador tiene el plan "Catálogo" con el código
// "catalog" y 0 generaciones. El generador traducía lo que manda Laravel a
// "catalogo", no lo encontraba y le ponía 5 generaciones y 10 cambios.
//
// Requiere `npm run build` previo (abre el panel).
//
//   node scripts/_test-codigos-de-plan.mjs
import { createServer } from 'http';
import Database from 'better-sqlite3';
import puppeteer from 'puppeteer';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

const U = '8888';
// Laravel falso: cuatro compras pagadas del usuario 8888.
const compras = [
  { id: 31, payment_status: 'paid', refund_request_status: null, items: [{ metadata: { plan_slug: 'catalog' } }] },
  { id: 32, payment_status: 'paid', refund_request_status: null, items: [{ metadata: { plan_slug: 'creative' } }] },
  { id: 33, payment_status: 'paid', refund_request_status: null, items: [{ metadata: {}, item_name: 'Invitación de Catálogo' }] },
  { id: 34, payment_status: 'paid', refund_request_status: null, items: [{ item_name: 'Plan Oro', metadata: { plan_slug: 'oro' } }] },
];
const laravel = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.endsWith('/consume-token')) return res.end(JSON.stringify({ token: 'token-de-laravel' }));
  if (req.url.endsWith('/user')) return res.end(JSON.stringify({ id: U, name: 'Cliente de prueba', email: 'c@x.com' }));
  if (req.url.startsWith('/billing/history')) return res.end(JSON.stringify({ data: compras }));
  res.statusCode = 404; res.end('{}');
});
await new Promise((r) => laravel.listen(0, r));
process.env.VITE_API_BASE_URL = `http://127.0.0.1:${laravel.address().port}`;

const servidor = await iniciarServidorDePrueba();
try {
  const leer = (sql, ...p) => { const d = new Database(servidor.dbFile, { readonly: true }); try { return d.prepare(sql).all(...p); } finally { d.close(); } };
  const ejecutar = (sql, ...p) => { const d = new Database(servidor.dbFile); try { return d.prepare(sql).run(...p); } finally { d.close(); } };
  const plan = (compra) => leer('SELECT * FROM user_plans WHERE user_id = ? AND purchase_id = ?', U, compra)[0] || {};
  const entrar = async () => {
    const r = await fetch(`${servidor.baseUrl}/sso/consume?code=abc`, { redirect: 'manual' });
    return (r.headers.get('set-cookie') || '').split(';')[0];
  };
  const elPanel = async (cookie) => {
    const me = await (await fetch(`${servidor.baseUrl}/api/auth/me`, { headers: { Cookie: cookie } })).json();
    return me.user.plans;
  };

  // La lista de planes del administrador, como está en producción.
  ejecutar('DELETE FROM plan_config');
  const insertar = (...v) => ejecutar('INSERT INTO plan_config (plan_slug, plan_name, invites_included, generation_credits, iteration_credits, has_rsvp, price) VALUES (?, ?, 1, ?, ?, ?, ?)', ...v);
  insertar('premium', 'Plan Premium', 10, 20, 1, 100);
  insertar('catalog', 'Catálogo', 0, 0, 0, 30);
  insertar('creative', 'Creativa', 2, 10, 1, 55);
  // Como quedaron los clientes con el fallo: código viejo y los valores por defecto.
  ejecutar("INSERT OR REPLACE INTO users (user_id, name) VALUES (?, 'Cliente con planes viejos')", U);
  const planViejo = "INSERT INTO user_plans (user_id, purchase_id, plan_slug, plan_name, invites_included, invites_used, generation_credits, generation_used, iteration_credits, iteration_used) VALUES (?, ?, ?, ?, 1, 0, 5, ?, 10, 0)";
  ejecutar(planViejo, U, 31, 'catalogo', 'catalogo', 1);
  ejecutar(planViejo, U, 32, 'creativa', 'creativa', 0);

  console.log('Un cliente con los planes ya asignados con el fallo vuelve a entrar:');
  const cookie = await entrar();

  let p = plan(31);
  check(p.plan_slug === 'catalog' && p.plan_name === 'Catálogo', `Catálogo pasa al código de la lista (${p.plan_slug}, "${p.plan_name}")`);
  check(p.generation_credits === 0 && p.iteration_credits === 0, `con 0 generaciones y 0 cambios, como configuró el administrador (${p.generation_credits} y ${p.iteration_credits})`);
  check(p.generation_used === 1, `lo que ya había usado no se toca (${p.generation_used} usada)`);

  p = plan(32);
  check(p.plan_slug === 'creative' && p.plan_name === 'Creativa' && p.generation_credits === 2 && p.iteration_credits === 10, `Creativa: código de la lista y sus créditos (${p.plan_slug}, ${p.generation_credits} y ${p.iteration_credits})`);
  check((leer('SELECT has_rsvp FROM plan_config WHERE plan_slug = ?', p.plan_slug)[0] || {}).has_rsvp === 1, 'lo que el plan incluye (RSVP) ahora sí se encuentra');

  p = plan(33);
  check(p.plan_slug === 'catalog' && p.generation_credits === 0, `una compra sin código en Laravel se deduce por el nombre del artículo (${p.plan_slug}, ${p.generation_credits})`);

  p = plan(34);
  check(p.plan_slug === 'oro' && p.generation_credits === 5 && p.iteration_credits === 10, `un plan que no está en la lista del administrador queda como estaba, con los valores por defecto (${p.plan_slug}, ${p.generation_credits} y ${p.iteration_credits})`);

  console.log('Lo que ve en el panel:');
  let delPanel = (await elPanel(cookie)).find((x) => String(x.purchase_id) === '31') || {};
  check(delPanel.plan_name === 'Catálogo' && delPanel.generation_available === 0 && delPanel.iteration_available === 0, `el plan Catálogo le da 0 generaciones y 0 cambios (${delPanel.generation_available} y ${delPanel.iteration_available})`);
  const gen = await fetch(`${servidor.baseUrl}/api/generate-html`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ purchaseId: 31, prompt: 'una invitación' }) });
  check(gen.status === 400 && /créditos de generación/.test(await gen.text()), `y el servidor no le deja generar (${gen.status})`);
  check(plan(31).generation_used === 1, 'ese intento no le descuenta nada');

  console.log('Lo que el administrador le puso a mano a un plan correcto se conserva:');
  ejecutar('UPDATE user_plans SET generation_credits = 9 WHERE user_id = ? AND purchase_id = 32', U);
  await entrar();
  check(plan(32).generation_credits === 9, `las 9 generaciones que le puso el administrador siguen (${plan(32).generation_credits})`);

  console.log('El administrador da de alta después un plan que ya tenían comprado:');
  insertar('oro', 'Plan Oro', 3, 6, 0, 0);
  ejecutar('UPDATE user_plans SET generation_used = 2 WHERE user_id = ? AND purchase_id = 34', U);
  await entrar();
  p = plan(34);
  check(p.plan_name === 'Plan Oro' && p.generation_credits === 3 && p.generation_used === 2, `al volver a entrar pasa a tener lo configurado, sin perder lo usado (${p.plan_name}, ${p.generation_credits} generaciones, ${p.generation_used} usadas)`);

  console.log('Un plan que no estaba en la lista y el administrador da de alta después (con la sesión abierta):');
  ejecutar(planViejo, U, 39, 'free', 'free', 1);
  await elPanel(cookie);
  check(plan(39).generation_credits === 5, `mientras no está en la lista no se toca (${plan(39).generation_credits})`);
  insertar('free', 'Gratis', 1, 2, 0, 0);
  delPanel = (await elPanel(cookie)).find((x) => String(x.purchase_id) === '39') || {};
  p = plan(39);
  check(p.plan_name === 'Gratis' && p.generation_credits === 1 && p.generation_used === 1 && delPanel.generation_available === 0, `al cargar el panel pasa a lo configurado (${p.plan_name}, ${p.generation_credits} generaciones, ${p.generation_used} usadas, ${delPanel.generation_available} disponibles)`);

  console.log('Con una sesión ya abierta (sin volver a entrar por Laravel):');
  ejecutar(planViejo, U, 36, 'catalogo', 'catalogo', 2);
  delPanel = (await elPanel(cookie)).find((x) => String(x.purchase_id) === '36') || {};
  p = plan(36);
  check(p.plan_slug === 'catalog' && p.generation_credits === 0 && p.generation_used === 2, `al cargar el panel, el plan viejo se corrige (${p.plan_slug}, ${p.generation_credits} generaciones, ${p.generation_used} usadas)`);
  check(delPanel.generation_available === 0, `y el panel ya le muestra 0 (${delPanel.generation_available})`);
  // Un plan hecho a mano por el administrador, con un código que no es de ningún plan conocido, no se toca.
  ejecutar(planViejo, U, 37, 'cortesia', 'Cortesía', 0);
  await elPanel(cookie);
  check(plan(37).plan_slug === 'cortesia' && plan(37).generation_credits === 5, `un plan a mano del administrador no se toca (${plan(37).plan_slug}, ${plan(37).generation_credits})`);

  console.log('El administrador asigna un plan desde Usuarios con el código viejo:');
  const H = { Authorization: `Bearer ${servidor.tokenAdmin}`, 'Content-Type': 'application/json' };
  const asignar = await fetch(`${servidor.baseUrl}/api/admin/users/${U}/plans`, { method: 'POST', headers: H, body: JSON.stringify({ purchase_id: 77, plan_slug: 'catalogo', generation_credits: 0, iteration_credits: 0, invites_included: 1 }) });
  const cuerpo = await asignar.json();
  check(asignar.ok && cuerpo.plan.plan_slug === 'catalog' && cuerpo.plan.plan_name === 'Catálogo', `se guarda con el código y el nombre de la lista (${cuerpo.plan?.plan_slug}, "${cuerpo.plan?.plan_name}")`);

  console.log('Si la lista está escrita con los códigos del generador, ocurre al revés:');
  ejecutar('DELETE FROM plan_config');
  insertar('catalogo', 'Plan Catálogo', 4, 8, 0, 25);
  insertar('premium', 'Plan Premium', 10, 20, 1, 100);
  ejecutar(planViejo, U, 38, 'catalog', 'catalog', 0);
  delPanel = (await elPanel(cookie)).find((x) => String(x.purchase_id) === '38') || {};
  check(plan(38).plan_slug === 'catalogo' && plan(38).generation_credits === 4 && plan(38).iteration_credits === 8, `el plan con el código de Laravel pasa al de la lista, con sus créditos (${plan(38).plan_slug}, ${plan(38).generation_credits} y ${plan(38).iteration_credits})`);
  check(delPanel.generation_available === 4, `y el panel le muestra 4 (${delPanel.generation_available})`);

  console.log('El panel nombra el plan como en la lista del administrador (antes salía "Básico"):');
  ejecutar('DELETE FROM plan_config');
  insertar('premium', 'Plan Premium', 10, 20, 1, 100);
  insertar('catalog', 'Catálogo', 0, 0, 0, 30);
  insertar('creative', 'Creativa', 2, 10, 1, 55);
  ejecutar("UPDATE user_plans SET plan_slug = 'catalog', plan_name = 'Catálogo', generation_credits = 0, iteration_credits = 0 WHERE user_id = ? AND purchase_id = ?", servidor.usuarioId, servidor.planId);
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
  try {
    const page = await browser.newPage();
    await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
    await page.goto(`${servidor.baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => /0\/0/.test(document.body.innerText), { timeout: 60000 });
    await new Promise((r) => setTimeout(r, 800));
    const texto = await page.evaluate(() => document.body.innerText);
    check(/Catálogo/.test(texto) && !/Básico/.test(texto) && !/0\/5|0\/10/.test(texto), `la tarjeta dice "Catálogo" con 0/0 y no "Básico" (${texto.replace(/\s+/g, ' ').slice(0, 110)})`);
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.textContent.trim().toLowerCase() === 'en').click());
    await new Promise((r) => setTimeout(r, 700));
    const en = await page.evaluate(() => document.body.innerText);
    check(/Catalog/.test(en) && !/Basic/.test(en), `en inglés dice "Catalog" y no "Basic" (${en.replace(/\s+/g, ' ').slice(0, 110)})`);
  } finally {
    await browser.close();
  }
} finally {
  await servidor.detener();
  laravel.close();
}
console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}`);
process.exit(fallos === 0 ? 0 : 1);
