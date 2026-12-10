import React from 'react';
import { Plus, Trash2, ChevronUp, ChevronDown, Info } from 'lucide-react';
import { EventPack, EventFormData, FieldDef, RepeatItem, SectionDef } from '../../services/composeService';
import { useLanguage, SECTION_TITLE_EN } from '../../i18n';

/**
 * Form generated from the event's knowledge pack. Repeatable groups (parents,
 * padrinos, damas, chambelanes, places, itinerary, gifts) have no fixed
 * limit: "Agregar otra…" adds a row, rows can be reordered and removed.
 */

interface Props {
  pack: EventPack;
  data: EventFormData;
  onChange: (next: EventFormData) => void;
  missingKeys: Set<string>;
  lang?: string;
}

// ---------------------------------------------------------------------------
// BILINGÜE: conceptos del formulario en inglés (por label español exacto;
// los packs del servidor quedan intactos — solo la VISTA se traduce).
// ---------------------------------------------------------------------------
const LABEL_EN: Record<string, string> = {
  'Nombre de la quinceañera': 'Quinceañera’s full name',
  'Nombre de la mamá': 'Mom’s name',
  'Nombre de la mamá o de los papás': 'Mom’s or parents’ name',
  'Nombre del bebé': 'Baby’s name',
  'Nombre del niño o la niña': 'Child’s name',
  'Nombre del festejado(a)': 'Honoree’s name',
  'Nombre de quien se confirma': 'Confirmand’s name',
  'Nombre del anfitrión o del evento': 'Host or event name',
  'Nombre completo': 'Full name',
  'Nombre': 'Name',
  'Nombres': 'Names',
  'Fecha del evento': 'Event date',
  'Hora del evento': 'Event time',
  'Hora': 'Time',
  'Nombre del lugar': 'Venue name',
  'Dirección': 'Address',
  'Papás (anfitriones)': 'Parents (hosts)',
  'Papás': 'Parents',
  'Padrinos': 'Godparents',
  'Temática': 'Theme',
  'Motivo del evento': 'Occasion',
  'Fecha límite para confirmar': 'RSVP deadline',
  'Itinerario (hora + actividad, una por línea)': 'Itinerary (time + activity, one per line)',
  'Código de vestimenta': 'Dress code',
  'Mesa de regalos / sugerencia': 'Gift registry / suggestion',
  'Actividad': 'Activity',
  'Detalle': 'Detail',
  'Detalle (opcional)': 'Detail (optional)',
  'Edad': 'Age',
  '¿Cuántos años cumple?': 'How old are they turning?',
  'En memoria': 'In memoriam',
  'Enlace (opcional)': 'Link (optional)',
  'Frase de portada (opcional)': 'Cover phrase (optional)',
  'Incluir galería de fotos (podrás subir tus fotos en el editor)': 'Include photo gallery (you can upload photos in the editor)',
  'Enlace de Google Maps (opcional)': 'Google Maps link (optional)',
  'Familia de': 'Family of',
  'Padrinos de': 'Godparents of',
  'Parentesco': 'Relationship',
  'Evento solo para adultos': 'Adults-only event',
  'Tipo': 'Type',
  '¿Qué ocurre ahí?': 'What happens there?',
  'Nota para los invitados (opcional)': 'Note for guests (optional)',
  'Dama de honor': 'Maid of honor',
  'Chambelán de honor': 'Lead chambelán',
  'Nombre de la primera persona': 'First person’s name',
  'Nombre de la segunda persona': 'Second person’s name',
  'Lugar de la recepción': 'Reception venue',
  'Lugar del evento': 'Event venue',
  'Lugar de la fiesta': 'Party venue',
  'Lugar de la ceremonia': 'Ceremony venue',
  'Nombre de la iglesia': 'Church name',
  'Itinerario': 'Itinerary',
  'Vestimenta': 'Dress code'
};
const LABEL_ITEM_EN: Record<string, string> = { Elemento: 'Item' };
const labelEn = (label: string): string => LABEL_EN[label.trim()] || label;
/** Ayudas, botones y títulos de grupo: el servidor los manda en español. */
const OTROS_EN: Record<string, string> = {
  'Nombre y apellidos': 'First and last names',
  'Ej.: el color blanco está reservado': 'E.g. white is reserved',
  'Ej.: Mis XV años': 'E.g. My Sweet Fifteen',
  'Ej.: Ana López': 'E.g. Anna Lopez',
  'Ej.: Luis Pérez': 'E.g. Louis Perez',
  'Agregar otra persona': 'Add another person',
  'Agregar otros padrinos': 'Add more godparents',
  'Agregar otra dama': 'Add another bridesmaid',
  'Agregar otro chambelán': 'Add another escort',
  'Agregar otro lugar': 'Add another place',
  'Agregar otro momento': 'Add another moment',
  'Agregar otra opción': 'Add another option',
  'Agregar otro caballero': 'Add another groomsman',
  'Persona': 'person', 'Padrinos': 'godparents', 'Dama': 'bridesmaid', 'Chambelán': 'escort',
  'Lugar': 'place', 'Momento': 'moment', 'Opción de regalo': 'gift option',
  'Dama de honor': 'bridesmaid', 'Caballero de honor': 'groomsman',
  'Damas': 'Bridesmaids', 'Chambelanes': 'Escorts',
  'Damas de honor': 'Bridesmaids', 'Caballeros de honor': 'Groomsmen',
  'Primera persona': 'First person', 'Segunda persona': 'Second person',
  'Nombre y Nombre Apellido': 'First and last names',
  'Parroquia, salón, jardín…': 'Church, hall, garden…',
  'Calle, número, colonia, ciudad': 'Street, number, neighborhood, city',
  'Recepción, cena, vals…': 'Reception, dinner, waltz…',
  'Tienda y número de evento, o una nota': 'Store and event number, or a note',
  'Lo que escribas aquí será visible para cualquiera que tenga el enlace de la invitación. Evita publicar números de cuenta completos.': 'Anything you write here will be visible to anyone with the invitation link. Avoid posting full account numbers.',
  'Puedes agregar hasta 4 lugares.': 'You can add up to 4 places.',
  'Ej.: 5': 'E.g. 5'
};
/** Un texto de ayuda en el idioma elegido; si no hay traducción, tal como vino. */
const ayudaEn = (lang: string, texto?: string): string | undefined => (lang === 'en' && texto ? OTROS_EN[texto.trim()] || texto : texto);

/** Sugerencias de las listas (parentesco, tipo de padrinazgo, lugar…): el
 *  pack las manda en español. En inglés se ofrecen ya traducidas, así la
 *  persona ve y elige el texto en su idioma. */
const OPCION_EN: Record<string, string> = {
  'Mamá': 'Mom', 'Papá': 'Dad', 'Madrastra': 'Stepmother', 'Padrastro': 'Stepfather', 'Tutor': 'Guardian', 'Tutora': 'Guardian',
  'Abuela': 'Grandmother', 'Abuelo': 'Grandfather',
  'Velación': 'Wedding witnesses', 'Anillos': 'Rings', 'Anillo': 'Ring', 'Arras': 'Arras coins', 'Lazo': 'Lasso', 'Biblia y rosario': 'Bible and rosary',
  'Cojines': 'Cushions', 'Ramo': 'Bouquet', 'Brindis': 'Toast', 'Pastel': 'Cake', 'Testigos civiles': 'Civil witnesses',
  'Bautizo': 'Baptism', 'Confirmación': 'Confirmation', 'Primera comunión': 'First Communion', 'Medalla': 'Medal', 'Recuerdos': 'Keepsakes',
  'Ceremonia religiosa': 'Religious ceremony', 'Misa': 'Mass', 'Misa de acción de gracias': 'Thanksgiving Mass', 'Ceremonia civil': 'Civil ceremony', 'Recepción': 'Reception', 'Fiesta': 'Party',
  // Padrinos de XV, bautizo y confirmación
  'Corona': 'Crown', 'Cojín': 'Cushion', 'Última muñeca': 'Last doll', 'Zapatillas': 'Shoes', 'Vestido': 'Dress', 'Música': 'Music',
  'Vela': 'Candle', 'Ropón': 'Christening gown', 'Concha': 'Baptismal shell',
  'Formal': 'Formal', 'Etiqueta / Black tie': 'Black tie', 'Cóctel': 'Cocktail', 'Casual elegante': 'Smart casual', 'Vaquero': 'Western', 'Temático': 'Themed',
  'Mesa de regalos': 'Gift table', 'Lluvia de sobres': 'Card box', 'Transferencia': 'Bank transfer'
};
const opcionEn = (lang: string, opcion: string): string => (lang === 'en' ? OPCION_EN[opcion.trim()] || opcion : opcion);

const SectionTitle: React.FC<{ label: string }> = ({ label }) => <>{label}</>;

const inputClass = (invalid: boolean) =>
  `w-full bg-white border ${invalid ? 'border-red-300 ring-1 ring-red-200' : 'border-pink-200 hover:border-pink-400'} px-3 py-2.5 rounded-xl text-gray-800 focus:outline-none focus:ring-2 focus:ring-pink-300 transition-all text-[15px] placeholder:text-gray-400`;

export const emptyItem = (field: FieldDef): RepeatItem => {
  const item: RepeatItem = {};
  for (const f of field.itemFields || []) item[f.key] = f.type === 'checkbox' ? false : '';
  return item;
};

/** Initial data: repeat groups start with their suggested number of empty rows. */
export const initialFormData = (pack: EventPack): EventFormData => {
  const data: EventFormData = {};
  for (const s of pack.sections) {
    for (const f of s.fields) {
      if (f.type === 'repeat') data[f.key] = Array.from({ length: f.suggested || 0 }, () => emptyItem(f));
      else data[f.key] = f.type === 'checkbox' ? false : '';
    }
  }
  return data;
};

interface FieldInputProps {
  field: FieldDef;
  value: string | boolean;
  onChange: (v: string | boolean) => void;
  invalid: boolean;
  id: string;
  data: EventFormData;
  /** Id del paquete de evento (boda, quinceanera…): algunas ayudas dependen de él. */
  evento?: string;
}

const FieldInput: React.FC<FieldInputProps> = ({ field, value, onChange, invalid, id, data, evento }) => {
  const { lang } = useLanguage();
  const label = lang === 'en' ? labelEn(field.label) : field.label;
  /** La ayuda en el idioma elegido. El ejemplo de la frase de portada cambia
   *  según el evento: no es lo mismo unos XV años que una boda. */
  const ayuda = (): string | undefined => {
    const texto = field.placeholder;
    if (lang !== 'en' || !texto) return texto;
    if (/^Ej\.: Mis XV años$/i.test(texto.trim()) && !/quince|xv/i.test(evento || '')) {
      return /boda|wedding/i.test(evento || '') ? 'E.g. We’re getting married!' : 'E.g. Our special day';
    }
    return ayudaEn(lang, texto);
  };
  if (field.type === 'checkbox') {
    return (
      <label htmlFor={id} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none py-2">
        <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 accent-pink-500" />
        {label}
      </label>
    );
  }
  if (field.type === 'textarea') {
    return <textarea id={id} rows={3} value={String(value || '')} onChange={(e) => onChange(e.target.value)} placeholder={ayuda()} className={inputClass(invalid) + ' resize-none'} />;
  }
  if (field.type === 'select' && field.optionsFrom) {
    return (
      <select id={id} value={String(value || '')} onChange={(e) => onChange(e.target.value)} className={inputClass(invalid)}>
        <option value="">{lang === 'en' ? 'Select…' : 'Selecciona…'}</option>
        {field.optionsFrom.map((o) => {
          const fromData = o.labelFrom ? String(data[o.labelFrom] || '').trim() : '';
          return <option key={o.value} value={o.value}>{fromData || ayudaEn(lang, o.fallback) || o.fallback || o.value}</option>;
        })}
      </select>
    );
  }
  if (field.type === 'select' && !field.allowCustom) {
    return (
      <select id={id} value={String(value || '')} onChange={(e) => onChange(e.target.value)} className={inputClass(invalid)}>
        <option value="">{lang === 'en' ? 'Select…' : 'Selecciona…'}</option>
        {(field.options || []).map((o) => <option key={o} value={o}>{opcionEn(lang, o)}</option>)}
      </select>
    );
  }
  if (field.type === 'select') {
    // Suggestions plus free text (e.g. a padrinos role the list doesn't have).
    const listId = `${id}-options`;
    return (
      <>
        <input id={id} list={listId} value={String(value || '')} onChange={(e) => onChange(e.target.value)} placeholder={ayuda() || (lang === 'en' ? 'Choose or type…' : 'Elige o escribe…')} className={inputClass(invalid)} />
        <datalist id={listId}>{(field.options || []).map((o) => <option key={o} value={opcionEn(lang, o)} />)}</datalist>
      </>
    );
  }
  const type = field.type === 'url' ? 'url' : field.type === 'date' ? 'date' : field.type === 'time' ? 'time' : 'text';
  return <input id={id} type={type} value={String(value || '')} onChange={(e) => onChange(e.target.value)} placeholder={ayuda()} className={inputClass(invalid)} />;
};

const Label: React.FC<{ field: FieldDef; htmlFor: string }> = ({ field, htmlFor }) => {
  const { lang } = useLanguage();
  return field.type === 'checkbox' ? null : (
    <label htmlFor={htmlFor} className="text-xs font-semibold text-gray-600 uppercase tracking-wide">
      {lang === 'en' ? labelEn(field.label) : field.label} {field.required && <span className="text-red-400">*</span>}
    </label>
  );
};

interface RepeatProps {
  field: FieldDef;
  items: RepeatItem[];
  onChange: (items: RepeatItem[]) => void;
  missingKeys: Set<string>;
  data: EventFormData;
  evento?: string;
}

const RepeatGroup: React.FC<RepeatProps> = ({ field, items, onChange, missingKeys, data, evento }) => {
  const { lang } = useLanguage();
  // El nombre de cada fila ("Persona 3", "Lugar 1"…) también va en el idioma elegido.
  const itemLabelText = () => {
    const base = field.itemLabel || (lang === 'en' ? 'Item' : 'Elemento');
    const texto = lang === 'en' ? (LABEL_ITEM_EN[base.trim()] || ayudaEn(lang, base) || base) : base;
    return lang === 'en' ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto;
  };
  const nombreItem = () => (lang === 'en' ? String(itemLabelText()).toLowerCase() : field.itemLabel || 'elemento');
  const update = (index: number, key: string, value: string | boolean) => {
    const next = items.map((it, i) => (i === index ? { ...it, [key]: value } : it));
    onChange(next);
  };
  const move = (index: number, dir: -1 | 1) => {
    const j = index + dir;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[index], next[j]] = [next[j], next[index]];
    onChange(next);
  };
  const removeAt = (index: number) => onChange(items.filter((_, i) => i !== index));
  const atMax = !!field.max && items.length >= field.max;
  const add = () => { if (!atMax) onChange([...items, emptyItem(field)]); };
  const groupMissing = missingKeys.has(field.key);

  return (
    <div className="flex flex-col gap-3">
      {field.notice && (
        <p className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          <Info className="w-4 h-4 shrink-0 mt-0.5" /> {ayudaEn(lang, field.notice)}
        </p>
      )}
      {items.map((item, index) => (
        <div key={index} className="rounded-2xl border border-pink-100 bg-pink-50/40 p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-semibold text-pink-700">{itemLabelText()} {index + 1}</span>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={lang === 'en' ? 'Move up' : 'Subir'} className="p-1.5 rounded-lg text-gray-500 hover:bg-white disabled:opacity-30"><ChevronUp className="w-4 h-4" /></button>
              <button type="button" onClick={() => move(index, 1)} disabled={index === items.length - 1} aria-label={lang === 'en' ? 'Move down' : 'Bajar'} className="p-1.5 rounded-lg text-gray-500 hover:bg-white disabled:opacity-30"><ChevronDown className="w-4 h-4" /></button>
              <button type="button" onClick={() => removeAt(index)} aria-label={lang === 'en' ? `Remove ${nombreItem()} ${index + 1}` : `Quitar ${field.itemLabel || 'elemento'} ${index + 1}`} className="p-1.5 rounded-lg text-gray-500 hover:bg-white hover:text-red-500"><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(field.itemFields || []).map((f) => {
              const id = `f-${field.key}-${index}-${f.key}`;
              const wide = f.type === 'textarea' || (f.key === 'nombre' || f.key === 'nombres' || f.key === 'lugar' || f.key === 'actividad');
              return (
                <div key={f.key} className={`flex flex-col gap-1 ${wide ? 'sm:col-span-2' : ''}`}>
                  <Label field={f} htmlFor={id} />
                  <FieldInput field={f} id={id} data={data} evento={evento} value={item[f.key] ?? ''} invalid={missingKeys.has(`${field.key}.${index}.${f.key}`)} onChange={(v) => update(index, f.key, v)} />
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {atMax ? (
        <p className="text-xs text-gray-500">{ayudaEn(lang, field.maxNotice) || (lang === 'en' ? `Maximum ${field.max}.` : `Máximo ${field.max}.`)}</p>
      ) : (
        <button type="button" onClick={add} className={`self-start flex items-center gap-2 px-4 py-2 rounded-xl border-2 border-dashed ${groupMissing ? 'border-red-300 text-red-500' : 'border-pink-300 text-pink-600'} hover:bg-pink-50 text-sm font-semibold transition-colors`}>
          <Plus className="w-4 h-4" /> {items.length === 0 ? `${lang === 'en' ? 'Add' : 'Agregar'} ${String(ayudaEn(lang, field.itemLabel) || field.itemLabel || '').toLowerCase()}` : ayudaEn(lang, field.addLabel) || (lang === 'en' ? 'Add another' : 'Agregar otro')}
        </button>
      )}
    </div>
  );
};

const Section: React.FC<{ section: SectionDef; data: EventFormData; set: (k: string, v: EventFormData[string]) => void; missingKeys: Set<string>; evento?: string }> = ({ section, data, set, missingKeys, evento }) => {
  const { lang } = useLanguage();
  return (
    <section className="bg-white/80 rounded-3xl border border-pink-200 shadow-sm p-5 flex flex-col gap-4" aria-labelledby={`sec-${section.id}`}>
    <div>
      <h3 id={`sec-${section.id}`} className="text-lg font-bold text-gray-800">{lang === 'en' ? (SECTION_TITLE_EN[section.title.trim()] || section.title) : section.title}</h3>
      {section.description && lang !== 'en' && <p className="text-sm text-gray-500 mt-0.5">{section.description}</p>}
    </div>
    {section.fields.map((field) => {
      if (field.type === 'repeat') {
        return (
          <div key={field.key} className="flex flex-col gap-2">
            {field.title && <h4 className="text-sm font-semibold text-gray-700">{ayudaEn(lang, field.title)}</h4>}
            <RepeatGroup field={field} items={(data[field.key] as RepeatItem[]) || []} onChange={(items) => set(field.key, items)} missingKeys={missingKeys} data={data} evento={evento} />
          </div>
        );
      }
      const id = `f-${field.key}`;
      return (
        <div key={field.key} className="flex flex-col gap-1">
          <Label field={field} htmlFor={id} />
          <FieldInput field={field} id={id} data={data} evento={evento} value={(data[field.key] as string | boolean) ?? ''} invalid={missingKeys.has(field.key)} onChange={(v) => set(field.key, v)} />
        </div>
      );
    })}
  </section>
  );
};

export const DynamicEventForm: React.FC<Props> = ({ pack, data, onChange, missingKeys }) => {
  const set = (key: string, value: EventFormData[string]) => onChange({ ...data, [key]: value });
  return (
    <div className="flex flex-col gap-4">
      {pack.sections.map((s) => <Section key={s.id} section={s} data={data} set={set} missingKeys={missingKeys} evento={pack.id} />)}
    </div>
  );
};
