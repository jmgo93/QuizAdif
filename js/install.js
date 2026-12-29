// Instalación como app: botón propio en Chrome, Edge y Android; instrucciones donde el navegador no lo permite.
import { btn, icon, modal, toast } from './ui.js';
import { isInstalled, isIOS } from './reminders.js';

let deferred = null;
const listeners = new Set();
export const onInstallChange = (fn) => listeners.add(fn);
const notify = () => listeners.forEach(fn => fn());
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; notify(); });
addEventListener('appinstalled', () => { deferred = null; toast('App instalada. Ya tienes el icono en tu dispositivo.'); notify(); });

export const canPrompt = () => Boolean(deferred);
export { isInstalled };

export async function install() {
  if (deferred) { const e = deferred; deferred = null; e.prompt(); await e.userChoice; notify(); return; }
  const mac = /Macintosh/.test(navigator.userAgent), firefox = /Firefox/.test(navigator.userAgent), android = /Android/.test(navigator.userAgent);
  const steps = isIOS() ? ['Abre esta página en Safari.', 'Pulsa el botón <b>Compartir</b> (el cuadrado con una flecha hacia arriba).', 'Elige <b>Añadir a pantalla de inicio</b> y confirma.']
    : android ? ['Abre el menú del navegador (<b>⋮</b>).', 'Pulsa <b>Instalar aplicación</b> o <b>Añadir a pantalla de inicio</b>.']
      : firefox ? ['Abre esta página en <b>Edge</b> o <b>Chrome</b>.', 'Pulsa el icono de instalar que aparece en la barra de direcciones.']
        : mac && !/Chrome|Edg/.test(navigator.userAgent) ? ['En Safari, abre el menú <b>Archivo</b>.', 'Elige <b>Añadir al Dock</b>.']
          : ['Pulsa el icono de instalar en la barra de direcciones, o abre el menú del navegador (<b>⋮</b> o <b>…</b>).', 'En Edge: <b>Aplicaciones → Instalar este sitio como una aplicación</b>. En Chrome: <b>Enviar, guardar y compartir → Instalar página como aplicación</b>.', 'Marca <b>acceso directo en el escritorio</b> si te lo pregunta.'];
  const el = modal(`<div class="badge primary mb-4">${icon('download')}</div><h2 class="text-2xl">Instalar QuizMaster</h2>
    <p class="text-sm text-variant mt-1 mb-4">Tendrás su icono, se abrirá en su propia ventana y funcionará sin conexión.</p>
    <ol class="list-decimal ml-5 space-y-2 text-sm">${steps.map(s => `<li>${s}</li>`).join('')}</ol>
    <div class="flex justify-end mt-6">${btn('Entendido', 'data-close')}</div>`, { label: 'Instalar QuizMaster' });
  el.querySelector('[data-close]').onclick = () => el.close();
}
