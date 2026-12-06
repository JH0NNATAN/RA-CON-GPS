/* =====================================================
   CONFIGURACIÓN: cambia aquí las coordenadas del objetivo
   (en Google Maps: clic derecho sobre el punto → primera
   línea con los números → se copia "latitud, longitud")
   ===================================================== */
const OBJETIVO = {
    latitud: -18.288560,
    longitud: -66.840217
};
const RADIO_METROS = 20;     // el objeto solo se muestra dentro de este radio
const PRECISION_MAX = 100;   // metros. AR.js IGNORA lecturas GPS con peor precisión
const SUELO = -1.4;          // altura de los pies del objeto respecto a la cámara (metros)

/* OBJETO que va a aparecer:
   tipo   → 'cubo', 'esfera', 'cilindro', 'cono' o 'modelo'
   color  → cualquier color CSS (se ignora si el tipo es 'modelo')
   tamano → medida de su lado MÁS GRANDE en metros (el modelo se auto-escala a este tamaño)
   modelo → ruta del archivo .glb (solo se usa si tipo es 'modelo') */
const OBJETO = {
    tipo: 'modelo',
    color: '#e5383b',
    tamano: 2,
    modelo: 'modelos/crash.glb'
};
/* ===================================================== */

const el = (id) => document.getElementById(id);

let iniciado = false;              // evita iniciar la cámara varias veces
let watchId = null;
let estaCerca = false;             // según el GPS del teléfono
let camaraSincronizada = false;    // AR.js ya aceptó una lectura GPS
let estadoModelo = OBJETO.tipo === 'modelo' ? 'cargando' : 'listo';
let ultimaPrecision = null;
let objetoVisible = false;

/* ---------- Distancia: fórmula de Haversine (en metros) ---------- */
function distanciaHaversine(lat1, lon1, lat2, lon2) {
    const R = 6371000; // radio medio de la Tierra en metros
    const rad = (g) => g * Math.PI / 180;
    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ---------- Utilidades de interfaz ---------- */
function setEstadoGPS(texto, clase) {
    const e = el('estado-gps');
    e.textContent = texto;
    e.className = clase;
}

function setMensaje(texto, clase) {
    const m = el('mensaje');
    m.textContent = texto;
    m.className = clase || '';
}

function mostrarError(texto) {
    setEstadoGPS('Error', 'error');
    setMensaje(texto, 'error');
    el('panel').classList.add('con-error');   // resalta el botón "Volver a iniciar"
}

function formatearDistancia(m) {
    return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
}

/* ---------- Mensaje según el estado actual ---------- */
function refrescarMensaje() {
    if (estadoModelo === 'error') {
        return setMensaje('No se pudo cargar el modelo 3D (' + OBJETO.modelo + '). Revisa el nombre y la carpeta.', 'error');
    }
    if (ultimaPrecision === null) return;   // aún sin lecturas
    if (ultimaPrecision > PRECISION_MAX) {
        return setMensaje('Señal GPS débil (±' + Math.round(ultimaPrecision) + ' m). Sal a un lugar abierto.', 'aviso');
    }
    if (estaCerca && !camaraSincronizada) {
        return setMensaje('Ya estás cerca. Esperando que la cámara AR se sincronice con el GPS…', 'aviso');
    }
    if (estaCerca) {
        return setMensaje('¡Estás cerca! Mueve la cámara a tu alrededor para encontrar el objeto.', 'cerca');
    }
    setMensaje('Estás lejos. Acércate a menos de ' + RADIO_METROS + ' m del objetivo.');
}

/* ---------- Muestra u oculta el objeto 3D ---------- */
function actualizarObjeto() {
    const objeto = el('objeto');
    // Solo se muestra si estás dentro del radio Y AR.js ya colocó la cámara con el GPS
    const mostrar = estaCerca && camaraSincronizada && estadoModelo !== 'error';

    if (objeto) objeto.setAttribute('visible', mostrar);
    el('tarjeta').classList.toggle('cerca', mostrar);

    if (mostrar && !objetoVisible && 'vibrate' in navigator) navigator.vibrate(200);
    objetoVisible = mostrar;
}

/* ---------- Inicio de la experiencia ---------- */
async function iniciar() {
    if (iniciado) return;
    iniciado = true;

    el('btn-iniciar').disabled = true;
    el('pantalla-inicio').hidden = true;
    el('panel').hidden = false;
    el('objetivo-txt').textContent = OBJETIVO.latitud.toFixed(6) + ', ' + OBJETIVO.longitud.toFixed(6);
    el('modelo-estado').textContent = OBJETO.tipo === 'modelo' ? 'Cargando…' : 'Figura básica';
    setEstadoGPS('Esperando ubicación', 'espera');
    setMensaje('Concede los permisos de cámara y ubicación.');

    if (!window.isSecureContext) {
        return mostrarError('La página debe abrirse con HTTPS para usar cámara y GPS.');
    }
    if (!('geolocation' in navigator)) {
        return mostrarError('Este navegador no tiene GPS disponible.');
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return mostrarError('Este navegador no permite acceder a la cámara.');
    }

    // Se pide la cámara una vez para detectar un rechazo antes de crear la escena.
    try {
        const prueba = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' }
        });
        prueba.getTracks().forEach((t) => t.stop());
    } catch (err) {
        if (err.name === 'NotAllowedError') {
            return mostrarError('Permiso de cámara rechazado. Actívalo en el candado de la barra de direcciones y pulsa "Volver a iniciar".');
        }
        if (err.name === 'NotFoundError') {
            return mostrarError('No se encontró ninguna cámara en este dispositivo.');
        }
        return mostrarError('No se pudo abrir la cámara (' + err.name + ').');
    }

    crearEscena();
    iniciarGPS();
}

/* ---------- Atributos del objeto según la configuración ---------- */
function atributosObjeto() {
    const t = OBJETO.tamano;
    const comunes = `id="objeto" visible="false" ` +
        `animation="property: rotation; to: 0 360 0; loop: true; dur: 8000; easing: linear"`;

    if (OBJETO.tipo === 'modelo') {
        // La escala y la altura se ajustan solas al cargar el modelo (ver ajustarModelo)
        return `${comunes} gltf-model="url(${OBJETO.modelo})"`;
    }
    const formas = {
        cubo:     'primitive: box; width: 1; height: 1; depth: 1',
        esfera:   'primitive: sphere; radius: 0.5',
        cilindro: 'primitive: cylinder; radius: 0.5; height: 1',
        cono:     'primitive: cone; radius-bottom: 0.5; radius-top: 0; height: 1'
    };
    const forma = formas[OBJETO.tipo] || formas.cubo;
    return `${comunes} scale="${t} ${t} ${t}" geometry="${forma}" material="color: ${OBJETO.color}"`;
}

/* ---------- Escena A-Frame + AR.js (location-based) ---------- */
function crearEscena() {
    // gps-new-camera ya activa por sí sola los controles de orientación en el celular,
    // por eso no hace falta agregar otros atributos a la cámara.
    el('escena-contenedor').innerHTML = `
        <a-scene
            vr-mode-ui="enabled: false"
            arjs="sourceType: webcam; videoTexture: true; debugUIEnabled: false"
            renderer="antialias: true; alpha: true">

            <a-camera gps-new-camera="gpsMinDistance: 2; positionMinAccuracy: ${PRECISION_MAX}"></a-camera>

            <a-entity ${atributosObjeto()}
                gps-new-entity-place="latitude: ${OBJETIVO.latitud}; longitude: ${OBJETIVO.longitud}">
            </a-entity>
        </a-scene>`;

    const camara = document.querySelector('a-camera');
    const objeto = el('objeto');

    // AR.js avisa cuando acepta una lectura GPS (si la precisión es peor que PRECISION_MAX, no avisa)
    camara.addEventListener('gps-camera-update-position', () => {
        camaraSincronizada = true;
        el('sync').textContent = 'Sincronizada';
        actualizarObjeto();
        refrescarMensaje();
    });

    // Altura inicial (las figuras básicas apoyan su base en el suelo)
    objeto.addEventListener('loaded', () => {
        if (OBJETO.tipo !== 'modelo') {
            objeto.object3D.position.y = SUELO + OBJETO.tamano / 2;
        } else if (estadoModelo === 'cargando') {
            objeto.object3D.position.y = SUELO;
        }
    });

    objeto.addEventListener('model-loaded', ajustarModelo);
    objeto.addEventListener('model-error', () => {
        estadoModelo = 'error';
        el('modelo-estado').textContent = 'Error: no se encontró ' + OBJETO.modelo;
        refrescarMensaje();
        actualizarObjeto();
    });
}

/* ---------- Ajusta tamaño y altura del modelo .glb ---------- */
function ajustarModelo() {
    const objeto = el('objeto');
    const malla = objeto.getObject3D('mesh');
    try {
        const THREE = AFRAME.THREE;
        const pos = objeto.object3D.position.clone();
        const rot = objeto.object3D.rotation.clone();

        // Medimos el modelo "en limpio": sin escala, sin giro y en el origen
        objeto.object3D.position.set(0, 0, 0);
        objeto.object3D.rotation.set(0, 0, 0);
        objeto.object3D.scale.set(1, 1, 1);
        objeto.object3D.updateMatrixWorld(true);

        const caja = new THREE.Box3().setFromObject(malla);
        if (caja.isEmpty()) throw new Error('modelo vacío');
        const medida = caja.getSize(new THREE.Vector3());
        const mayor = Math.max(medida.x, medida.y, medida.z);
        const factor = OBJETO.tamano / mayor;

        objeto.object3D.scale.setScalar(factor);
        objeto.object3D.rotation.copy(rot);
        // x y z los dejó AR.js según las coordenadas GPS; solo cambiamos la altura
        objeto.object3D.position.set(pos.x, SUELO - caja.min.y * factor, pos.z);

        estadoModelo = 'listo';
        el('modelo-estado').textContent = 'Listo (' + OBJETO.tamano + ' m)';
    } catch (e) {
        estadoModelo = 'error';
        el('modelo-estado').textContent = 'Error al procesar el modelo';
    }
    refrescarMensaje();
    actualizarObjeto();
}

/* ---------- GPS: actualización continua de la ubicación ---------- */
function iniciarGPS() {
    watchId = navigator.geolocation.watchPosition(alRecibirPosicion, alFallarGPS, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000
    });
}

function alRecibirPosicion(pos) {
    const { latitude, longitude, accuracy } = pos.coords;
    const distancia = distanciaHaversine(latitude, longitude, OBJETIVO.latitud, OBJETIVO.longitud);

    estaCerca = distancia <= RADIO_METROS;
    ultimaPrecision = accuracy;

    setEstadoGPS('GPS activado', 'activo');
    el('lat').textContent = latitude.toFixed(6);
    el('lon').textContent = longitude.toFixed(6);
    el('precision').textContent = '±' + Math.round(accuracy) + ' m';
    el('distancia').textContent = formatearDistancia(distancia);
    el('progreso').style.width = Math.min(100, (RADIO_METROS / Math.max(distancia, 0.1)) * 100) + '%';

    refrescarMensaje();
    actualizarObjeto();
}

function alFallarGPS(err) {
    if (err.code === err.PERMISSION_DENIED) {
        mostrarError('Permiso de ubicación rechazado. Actívalo en el candado de la barra de direcciones y pulsa "Volver a iniciar".');
    } else if (err.code === err.POSITION_UNAVAILABLE) {
        mostrarError('GPS no disponible. Activa la ubicación del teléfono y sal a un lugar abierto.');
    } else {
        // Tiempo agotado: se sigue esperando, watchPosition volverá a intentarlo
        setEstadoGPS('Esperando ubicación', 'espera');
        setMensaje('Buscando señal GPS...');
    }
}

/* ---------- Detalles (panel desplegable) ---------- */
function alternarDetalles() {
    const lista = el('detalles');
    const abrir = lista.hidden;
    lista.hidden = !abrir;
    const btn = el('btn-detalles');
    btn.setAttribute('aria-expanded', String(abrir));
    btn.textContent = abrir ? 'Ocultar' : 'Detalles';
}

/* ---------- Reinicio ---------- */
function reiniciar() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    // Recargar es la forma más fiable de liberar cámara y sensores de AR.js
    location.reload();
}

el('btn-iniciar').addEventListener('click', iniciar);
el('btn-reiniciar').addEventListener('click', reiniciar);
el('btn-detalles').addEventListener('click', alternarDetalles);
