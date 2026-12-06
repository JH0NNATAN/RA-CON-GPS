/* =====================================================
   RA CON GPS  -  A-Frame 1.3.0 + AR.js 3.4.5 (Location-Based)
   ===================================================== */

/* ---------- CONFIGURACIÓN (lo único que debes modificar) ---------- */

// Coordenadas del lugar donde aparecerá el objeto (ejemplo: reemplázalas).
// En Google Maps: clic derecho sobre el punto -> la primera línea son
// "latitud, longitud" -> clic para copiar.
const OBJETIVO = {
    latitud: -18.288560,
    longitud: -66.840217
};

const RADIO_METROS = 20;                 // distancia para que aparezca el objeto
const MODELO = "modelos/crash.glb";  // ruta de TU objeto 3D (.glb)
const ESCALA = "5 5 5";                  // tamaño del objeto (prueba 0.1 o 5 si sale muy chico o grande)
const PRECISION_MAX = 100;               // metros; AR.js ignora lecturas GPS con peor precisión

/* ---------- ELEMENTOS DE LA INTERFAZ ---------- */
const $ = (id) => document.getElementById(id);
const pantallaInicio = $("pantalla-inicio");
const avisoInicio = $("aviso-inicio");
const panel = $("panel");
const estadoGps = $("estado-gps");
const txtLat = $("lat");
const txtLon = $("lon");
const txtDist = $("dist");
const mensaje = $("mensaje");
const btnIniciar = $("btn-iniciar");
const btnReiniciar = $("btn-reiniciar");

let iniciado = false;   // evita iniciar la cámara varias veces
let idWatch = null;
let objeto = null;      // entidad A-Frame con tu modelo

/* ---------- FÓRMULA DE HAVERSINE (distancia en metros) ---------- */
function distanciaMetros(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const rad = (g) => (g * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ---------- ESTADO EN PANTALLA ---------- */
function setEstado(clase, texto) {
    estadoGps.className = "estado " + clase;
    estadoGps.textContent = texto;
}

function setMensaje(clase, texto) {
    mensaje.className = "mensaje " + clase;
    mensaje.textContent = texto;
}

/* ---------- ESCENA DE REALIDAD AUMENTADA ---------- */
function crearEscena() {
    $("contenedor-ar").innerHTML = `
      <a-scene
        vr-mode-ui="enabled: false"
        arjs="sourceType: webcam; videoTexture: true; debugUIEnabled: false"
        renderer="antialias: true; alpha: true">

        <a-camera gps-new-camera="gpsMinDistance: 2; positionMinAccuracy: ${PRECISION_MAX}"></a-camera>

        <a-entity
          id="objeto"
          gltf-model="url(${MODELO})"
          scale="${ESCALA}"
          animation="property: rotation; to: 0 360 0; loop: true; dur: 8000; easing: linear"
          gps-new-entity-place="latitude: ${OBJETIVO.latitud}; longitude: ${OBJETIVO.longitud}"
          visible="false">
        </a-entity>
      </a-scene>`;

    objeto = $("objeto");
    objeto.addEventListener("model-error", () => {
        setMensaje("error", "No se pudo cargar " + MODELO + ". Revisa el nombre y la carpeta.");
    });
    // Nota: si la cámara es rechazada, AR.js muestra su propio aviso de error.
}

/* ---------- ACTUALIZACIÓN DEL GPS ---------- */
function alRecibirUbicacion(pos) {
    const { latitude, longitude, accuracy } = pos.coords;

    setEstado("ok", "Activado");
    txtLat.textContent = latitude.toFixed(6);
    txtLon.textContent = longitude.toFixed(6);

    const d = distanciaMetros(latitude, longitude, OBJETIVO.latitud, OBJETIVO.longitud);
    txtDist.textContent = d < 1000 ? d.toFixed(1) + " m" : (d / 1000).toFixed(2) + " km";

    const cerca = d <= RADIO_METROS;
    if (objeto) objeto.setAttribute("visible", cerca);

    if (cerca) {
        setMensaje("cerca", "¡Estás cerca! Mueve la cámara a tu alrededor para buscar el objeto.");
    } else if (accuracy > PRECISION_MAX) {
        setMensaje("lejos", "Precisión baja (±" + Math.round(accuracy) + " m). Sal a un lugar abierto.");
    } else {
        setMensaje("lejos", "Estás lejos del objetivo. Acércate a menos de " + RADIO_METROS + " m.");
    }
}

function alFallarUbicacion(err) {
    setEstado("error", "Error");
    txtDist.textContent = "--";
    if (objeto) objeto.setAttribute("visible", false);

    const textos = {
        1: "Permiso de ubicación rechazado. Actívalo en el candado de Chrome y reinicia.",
        2: "No se pudo obtener la ubicación. Activa el GPS del celular.",
        3: "Tiempo agotado buscando el GPS. Sal a un lugar abierto."
    };
    setMensaje("error", textos[err.code] || "Error de GPS desconocido.");
}

/* ---------- INICIO ---------- */
function iniciar() {
    if (iniciado) return;          // protección contra doble clic
    iniciado = true;
    btnIniciar.disabled = true;
    avisoInicio.textContent = "";

    if (!("geolocation" in navigator)) {
        iniciado = false;
        btnIniciar.disabled = false;
        avisoInicio.textContent = "Este navegador no tiene GPS disponible.";
        return;
    }
    if (!window.isSecureContext) {
        iniciado = false;
        btnIniciar.disabled = false;
        avisoInicio.textContent = "Se necesita HTTPS para usar cámara y GPS.";
        return;
    }

    // 1) Pedimos primero el permiso de ubicación
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            // 2) Con GPS concedido, creamos la escena (AR.js pide la cámara)
            pantallaInicio.hidden = true;
            panel.hidden = false;
            setEstado("espera", "Esperando ubicación");
            crearEscena();

            // 3) Seguimos la ubicación de forma continua
            idWatch = navigator.geolocation.watchPosition(alRecibirUbicacion, alFallarUbicacion, {
                enableHighAccuracy: true,
                maximumAge: 1000,
                timeout: 20000
            });
            alRecibirUbicacion(pos);
        },
        (err) => {
            iniciado = false;
            btnIniciar.disabled = false;
            avisoInicio.textContent =
                err.code === 1
                    ? "Rechazaste el permiso de ubicación. Actívalo en Chrome y vuelve a intentar."
                    : "No se pudo obtener el GPS. Actívalo e intenta de nuevo.";
        },
        { enableHighAccuracy: true, timeout: 20000 }
    );
}

/* ---------- VOLVER A INICIAR ---------- */
function reiniciar() {
    if (idWatch !== null) navigator.geolocation.clearWatch(idWatch);
    window.location.reload();   // libera la cámara y deja todo limpio
}

btnIniciar.addEventListener("click", iniciar);
btnReiniciar.addEventListener("click", reiniciar);