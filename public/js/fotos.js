// Achica una foto en el navegador antes de subirla (lado mayor 1280 px, JPEG), para que pese poco
// aunque venga de la cámara del celular. Devuelve un data URL.
const LIMITE = 650 * 1024;

function cargarImagen(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen. Probá con otra foto.')); };
    img.src = url;
  });
}

const pesoDe = (dataUrl) => Math.floor((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4);

export async function achicarFoto(file) {
  if (!file?.type?.startsWith('image/')) throw new Error('El archivo no es una imagen.');
  const img = await cargarImagen(file);
  for (const [lado, calidad] of [[1280, 0.75], [1024, 0.6], [800, 0.5]]) {
    const escala = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * escala));
    c.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', calidad);
    if (pesoDe(dataUrl) <= LIMITE) return dataUrl;
  }
  throw new Error('La foto es muy pesada. Probá con otra.');
}

// Maneja un <input type=file> con vista previa: devuelve { lista(), limpiar() }.
// Las miniaturas van en el elemento `previa`; cada una tiene un botón para quitarla.
export function selectorFotos(input, previa, { max = 4, yaTiene = () => 0, alError = () => {} } = {}) {
  let fotos = [];
  const pintar = () => {
    previa.innerHTML = fotos.map((f, i) => `<span class="tk-mini"><img src="${f}" alt="Foto ${i + 1}"><button type="button" data-quitar-foto="${i}" aria-label="Quitar la foto ${i + 1}">×</button></span>`).join('');
    previa.hidden = !fotos.length;
  };
  input.addEventListener('change', async () => {
    const archivos = [...(input.files || [])];
    input.value = '';
    for (const f of archivos) {
      if (fotos.length + yaTiene() >= max) { alError(`Se pueden adjuntar hasta ${max} fotos por ticket.`); break; }
      try { fotos.push(await achicarFoto(f)); } catch (err) { alError(err.message); }
    }
    pintar();
  });
  previa.addEventListener('click', (e) => {
    const b = e.target.closest('[data-quitar-foto]');
    if (!b) return;
    fotos.splice(Number(b.dataset.quitarFoto), 1);
    pintar();
  });
  return { lista: () => [...fotos], limpiar: () => { fotos = []; pintar(); } };
}
