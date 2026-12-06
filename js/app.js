/* =====================================================
   CONFIGURACIÓN: cambia aquí las coordenadas del objetivo
   (en Google Maps: clic derecho sobre el punto → primera
   línea con los números → se copia "latitud, longitud")
   ===================================================== */
const OBJETIVO = {
    latitud: -18.2872033,
    longitud: -66.8418597
};
const RADIO_METROS = 20;   // el objeto solo se muestra dentro de este radio

/* OBJETO que va a aparecer:
   tipo   → 'cubo', 'esfera', 'cilindro', 'cono' o 'modelo'
   color  → cualquier color CSS (se ignora si el tipo es 'modelo')
   tamano → tamaño aproximado en metros
   modelo → ruta del archivo .glb (solo se usa si tipo es 'modelo') */
const OBJETO = {
    tipo: 'modelo',
    color: '#e5383b',
    tamano: 0.05,
    modelo: 'models/crash.glb'
};
/* ===================================================== */

const el = (id) => document.getElementById(id);

let iniciado = false;      // evita iniciar la cámara varias veces
let watchId = null;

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
}

/* ---------- Inicio de la experiencia ---------- */
async function iniciar() {
    if (iniciado) return;
    iniciado = true;

    el('btn-iniciar').disabled = true;
    el('pantalla-inicio').hidden = true;
    el('panel').hidden = false;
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
    const comunes = `id="cubo" visible="false" position="0 1.5 0" scale="${t} ${t} ${t}" ` +
        `animation="property: rotation; to: 0 360 0; loop: true; dur: 6000; easing: linear"`;

    if (OBJETO.tipo === 'modelo') {
        return `${comunes} gltf-model="url(${OBJETO.modelo})"`;
    }
    const formas = {
        cubo:     'primitive: box; width: 1; height: 1; depth: 1',
        esfera:   'primitive: sphere; radius: 0.5',
        cilindro: 'primitive: cylinder; radius: 0.5; height: 1',
        cono:     'primitive: cone; radius-bottom: 0.5; radius-top: 0; height: 1'
    };
    const forma = formas[OBJETO.tipo] || formas.cubo;
    return `${comunes} geometry="${forma}" material="color: ${OBJETO.color}"`;
}

/* ---------- Escena A-Frame + AR.js (location-based) ---------- */
function crearEscena() {
    el('escena-contenedor').innerHTML = `
        <a-scene
            vr-mode-ui="enabled: false"
            arjs="sourceType: webcam; videoTexture: true; debugUIEnabled: false"
            renderer="antialias: true; alpha: true">

            <a-camera
                look-controls-enabled="false"
                arjs-device-orientation-controls="smoothingFactor: 0.1"
                gps-new-camera="gpsMinDistance: 2; positionMinAccuracy: 50">
            </a-camera>

            <a-entity ${atributosObjeto()}
                gps-new-entity-place="latitude: ${OBJETIVO.latitud}; longitude: ${OBJETIVO.longitud}">
            </a-entity>
        </a-scene>`;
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
    const cerca = distancia <= RADIO_METROS;

    setEstadoGPS('Activado', 'activo');
    el('lat').textContent = latitude.toFixed(6);
    el('lon').textContent = longitude.toFixed(6);
    el('precision').textContent = '±' + Math.round(accuracy) + ' m';
    el('distancia').textContent = Math.round(distancia) + ' m';

    if (cerca) {
        setMensaje('¡Estás cerca! Mueve la cámara para encontrar a Crash.', 'cerca');
    } else {
        setMensaje('Estás lejos. Acércate a menos de ' + RADIO_METROS + ' m del objetivo.');
    }

    // El objeto solo es visible dentro del radio
    const cubo = el('cubo');
    if (cubo) cubo.setAttribute('visible', cerca);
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

/* ---------- Reinicio ---------- */
function reiniciar() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    // Recargar es la forma más fiable de liberar cámara y sensores de AR.js
    location.reload();
}

el('btn-iniciar').addEventListener('click', iniciar);
el('btn-reiniciar').addEventListener('click', reiniciar);