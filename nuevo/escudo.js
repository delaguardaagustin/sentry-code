/* El escudo de SENTRY-CODE hecho de puntos.
   Se carga solo cuando la página ya se ve (lo pide index.html con import()), y usa
   three.js r170, que vive fijado en vendor/three.r170.module.min.js.

   Cómo se arma: assets/escudo-mapa.png es el logo reducido a sus trazos. Aquí se recorre
   ese mapa con una trama de panal y, donde hay color, se pone un punto de ese color.
   Los dos aros de puntos son el borde del medallón del logo.

   Si el equipo no lo mueve con soltura (menos de unos 26 cuadros por segundo), se retira
   solo y queda la imagen fija, assets/escudo-fijo.webp. */
import * as THREE from './vendor/three.r170.module.min.js'

const URL_MAPA = new URL('./assets/escudo-mapa.png', import.meta.url).href
const SEMILLA = 20261116
// Medidas del logo original (512 px): el anfitrión muestra un cuadrado de 560 px centrado en el medallón.
const LOGO = { marco: 560, cx: 246, cy: 252, mapaX: 40, mapaY: 46, mapaLado: 412 }
const AROS = [{ a: 236 / 560, b: 200 / 560, n: 260 }, { a: 258 / 560, b: 220 / 560, n: 300 }]
const GIRO_ARO = (4 * Math.PI) / 180
const FOV = 30
const DIST = 0.5 / Math.tan(((FOV / 2) * Math.PI) / 180) // a esta distancia el cuadro visible mide 1 de alto
const CUADRO_LENTO_MS = 38

const limitar = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))

// Azar con semilla (mulberry32): los puntos caen siempre en el mismo lugar, igual que en la imagen fija.
function azar(semilla) {
  let a = semilla >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function cargarImagen(url) {
  return new Promise((listo, fallo) => {
    const im = new Image()
    im.onload = () => listo(im)
    im.onerror = () => fallo(new Error('No se pudo leer el mapa del escudo'))
    im.src = url
  })
}

async function leerMapa() {
  const im = await cargarImagen(URL_MAPA)
  const c = document.createElement('canvas')
  c.width = im.naturalWidth
  c.height = im.naturalHeight
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(im, 0, 0)
  return g.getImageData(0, 0, c.width, c.height)
}

function armarPuntos(mapa, paso) {
  const { width: W, height: H, data } = mapa
  const corre = azar(SEMILLA) // desplazamiento de cada punto dentro de la trama
  const otro = azar(SEMILLA + 7) // todo lo demás
  const pos = [], col = [], disp = [], sem = [], ang = []
  const alto = paso * 0.8660254
  const escala = LOGO.mapaLado / W
  for (let j = 0; j * alto < H; j++) {
    const y = j * alto
    const corrido = j & 1 ? paso / 2 : 0
    for (let i = 0; i * paso + corrido < W; i++) {
      const x = i * paso + corrido
      const k = (Math.floor(y) * W + Math.floor(x)) * 4
      const r = data[k], g = data[k + 1], b = data[k + 2]
      if (r + g + b <= 90) continue
      const jx = (corre() - 0.5) * paso * 0.3
      const jy = (corre() - 0.5) * paso * 0.3
      const X = (LOGO.mapaX + (x + jx) * escala - LOGO.cx) / LOGO.marco
      const Y = -(LOGO.mapaY + (y + jy) * escala - LOGO.cy) / LOGO.marco
      const luz = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
      pos.push(X, Y, (luz - 0.6) * 0.02 + (otro() - 0.5) * 0.008)
      col.push(r / 255, g / 255, b / 255)
      // Al desarmarse, cada punto se aleja del centro: el escudo se abre como polvo, no como ruido.
      const largo = Math.hypot(X, Y) || 0.0001
      const empuje = largo + 0.1 + otro() * 0.55
      const giro = otro() * Math.PI * 2
      const desvio = otro() * 0.07
      disp.push((X / largo) * empuje + Math.cos(giro) * desvio, (Y / largo) * empuje + Math.sin(giro) * desvio + 0.04, (otro() - 0.5) * 0.9)
      sem.push(otro())
      ang.push(-1)
    }
  }
  const c = Math.cos(GIRO_ARO), s = Math.sin(GIRO_ARO)
  for (const aro of AROS) {
    for (let i = 0; i < aro.n; i++) {
      const t = (i / aro.n) * Math.PI * 2
      const ex = aro.a * Math.cos(t), ey = aro.b * Math.sin(t)
      const X = ex * c - ey * s, Y = ex * s + ey * c
      pos.push(X, Y, -0.012)
      col.push(0.49, 0.545, 0.6)
      const largo = Math.hypot(X, Y)
      const empuje = largo + 0.04 + otro() * 0.3
      disp.push((X / largo) * empuje, (Y / largo) * empuje, (otro() - 0.5) * 0.7)
      sem.push(otro())
      ang.push(t)
    }
  }
  return {
    pos: new Float32Array(pos), col: new Float32Array(col), disp: new Float32Array(disp),
    sem: new Float32Array(sem), ang: new Float32Array(ang),
  }
}

const VERTICES = /* glsl */ `
attribute vec3 aDisp;
attribute float aSeed;
attribute float aAng;
uniform float uT, uDisp, uFuerza, uTam, uEsc, uMin;
uniform vec2 uP;
uniform vec3 uOro, uCeleste;
varying vec3 vCol;
varying float vA;
void main() {
  // Cada punto se suelta a su tiempo: la dispersión no es pareja, se va deshilachando.
  float d = clamp(uDisp * 1.4 - aSeed * 0.4, 0.0, 1.0);
  d = d * d * (3.0 - 2.0 * d);
  vec3 p = position;
  float fase = aSeed * 6.2831853;
  p.x += 0.0016 * sin(uT * 0.9 + fase * 3.0);
  p.y += 0.0016 * cos(uT * 0.8 + fase * 5.0);
  p.z += 0.006 * sin(uT * 0.6 + fase * 7.0);
  // El puntero aparta los puntos cercanos y los dora.
  vec2 dv = p.xy - uP;
  float f = uFuerza * exp(-dot(dv, dv) / 0.0065);
  p.xy += normalize(dv + vec2(0.00001)) * f * 0.022;
  p.z += f * 0.05;
  vec3 q = mix(p, aDisp, d);
  q.z += sin(d * 3.14159265) * 0.18 * (aSeed - 0.5);
  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  gl_Position = projectionMatrix * mv;
  float tam = uTam * (0.9 + 0.2 * fract(aSeed * 7.31)) * (1.0 + f * 0.9) * (1.0 + d * 0.5);
  gl_PointSize = max(uMin, tam * uEsc / -mv.z);
  vec3 c = color;
  float a = 1.0;
  if (aAng >= 0.0) {
    // Los aros: un brillo que da la vuelta, como una ronda de vigilancia.
    float ronda = pow(max(0.0, cos(aAng - uT * 0.45)), 8.0);
    c = mix(color, uCeleste, ronda);
    a = mix(0.42, 1.0, ronda);
  }
  vCol = mix(c, uOro, clamp(f * 1.6, 0.0, 1.0));
  // Los puntos se apagan a medida que se alejan y antes de llegar al borde del lienzo,
  // para que el polvo se vea como una nube redonda y nunca como un cuadrado cortado.
  vec2 n = gl_Position.xy / gl_Position.w;
  float borde = 1.0 - smoothstep(0.93, 1.0, max(abs(n.x), abs(n.y)));
  float nube = 1.0 - d * smoothstep(0.5, 0.97, length(n));
  vA = a * (1.0 - smoothstep(0.1, 1.0, d)) * borde * nube;
}`

const FRAGMENTOS = /* glsl */ `
uniform float uVida;
varying vec3 vCol;
varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.36, r) * vA * uVida;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol, a);
}`

/* anfitriones: [{ el, ref, modo }]
   el   = caja cuadrada donde va el lienzo (ya trae la imagen fija adentro)
   ref  = elemento cuyo paso por la pantalla arma o desarma el escudo
   modo = 'salida' (se desarma al irse, como en la portada) o 'entrada' (se arma al llegar, como en el cierre) */
export async function iniciar(anfitriones) {
  const lienzo = document.createElement('canvas')
  lienzo.setAttribute('aria-hidden', 'true')
  let renderer
  try {
    renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: false, alpha: true, powerPreference: 'low-power' })
  } catch (e) {
    return null // sin WebGL: se queda la imagen fija
  }
  renderer.setClearColor(0x000000, 0)

  let mapa
  try {
    mapa = await leerMapa()
  } catch (e) {
    renderer.dispose()
    return null
  }
  const ladoMayor = Math.max(...anfitriones.map((a) => a.el.clientWidth || 0))
  const paso = ladoMayor < 360 ? 2 : 1.5 // trama más abierta en pantallas chicas: menos puntos
  const datos = armarPuntos(mapa, paso)

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(datos.pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(datos.col, 3))
  geo.setAttribute('aDisp', new THREE.BufferAttribute(datos.disp, 3))
  geo.setAttribute('aSeed', new THREE.BufferAttribute(datos.sem, 1))
  geo.setAttribute('aAng', new THREE.BufferAttribute(datos.ang, 1))
  const u = {
    uT: { value: 0 }, uDisp: { value: 0 }, uFuerza: { value: 0 }, uVida: { value: 0 },
    uTam: { value: ((paso * LOGO.mapaLado) / mapa.width / LOGO.marco) * 0.85 },
    uEsc: { value: 1 }, uMin: { value: 1.3 },
    uP: { value: new THREE.Vector2(9, 9) },
    uOro: { value: new THREE.Vector3(216 / 255, 172 / 255, 84 / 255) },
    uCeleste: { value: new THREE.Vector3(94 / 255, 200 / 255, 232 / 255) },
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: u, vertexShader: VERTICES, fragmentShader: FRAGMENTOS,
    transparent: true, depthTest: false, depthWrite: false, vertexColors: true,
  })
  const puntos = new THREE.Points(geo, mat)
  puntos.frustumCulled = false
  const grupo = new THREE.Group()
  grupo.add(puntos)
  const escena = new THREE.Scene()
  escena.add(grupo)
  const camara = new THREE.PerspectiveCamera(FOV, 1, 0.1, 10)
  camara.position.z = DIST

  let activo = -1, idCuadro = 0, antes = 0, t = 0, vida = 0, disp = 0
  let px = null, py = null, sx = 0, sy = 0, fx = 0, fy = 0, fuerza = 0
  let muestras = [], terminado = false
  const visibles = new Set()

  const dispersion = (a) => {
    const r = a.ref.getBoundingClientRect()
    if (!r.height) return 0
    return a.modo === 'salida' ? limitar(-r.top / (r.height * 0.7)) : limitar((r.bottom - innerHeight) / (r.height * 0.9))
  }

  const medir = () => {
    const a = anfitriones[activo]
    if (!a) return
    const lado = Math.round(a.el.clientWidth)
    if (!lado) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    renderer.setPixelRatio(dpr)
    renderer.setSize(lado, lado, false)
    u.uEsc.value = lado * dpr * DIST
    u.uMin.value = 1.3 * dpr
  }

  function descartar(recordar) {
    if (terminado) return
    terminado = true
    cancelAnimationFrame(idCuadro)
    observador.disconnect()
    tamano.disconnect()
    removeEventListener('pointermove', alMover)
    removeEventListener('pointerup', alSoltar)
    removeEventListener('pointercancel', alSoltar)
    document.removeEventListener('pointerout', alSalir)
    anfitriones.forEach((a) => a.el.classList.remove('con-3d'))
    lienzo.remove()
    geo.dispose()
    mat.dispose()
    renderer.dispose()
    if (recordar) {
      try { sessionStorage.setItem('escudo-fijo', '1') } catch (e) { /* sin almacenamiento: no pasa nada */ }
    }
  }

  function cuadro(ahora) {
    idCuadro = requestAnimationFrame(cuadro)
    const a = anfitriones[activo]
    if (!a) return
    const ms = ahora - antes
    antes = ahora
    const dt = limitar(ms / 1000, 0, 0.05)
    t += dt

    // Guardia de rendimiento: si los primeros cuadros salen lentos, se vuelve a la imagen fija.
    if (muestras && ms > 0 && ms < 250) {
      muestras.push(ms)
      if (muestras.length >= 70) {
        const orden = muestras.slice(10).sort((m, n) => m - n)
        muestras = null
        if (orden[orden.length >> 1] > CUADRO_LENTO_MS) {
          descartar(true)
          return
        }
      }
    }

    const objetivo = dispersion(a)
    disp += (objetivo - disp) * Math.min(1, dt * 7)

    let nx = 0, ny = 0, dentro = 0
    if (px !== null) {
      const caja = lienzo.getBoundingClientRect()
      if (caja.width) {
        nx = ((px - caja.left) / caja.width) * 2 - 1
        ny = -(((py - caja.top) / caja.height) * 2 - 1)
        dentro = Math.abs(nx) < 1.1 && Math.abs(ny) < 1.1 ? 1 : 0
      }
    }
    const suave = Math.min(1, dt * 5)
    sx += (limitar(nx, -1.5, 1.5) - sx) * suave
    sy += (limitar(ny, -1.5, 1.5) - sy) * suave
    fx += (nx - fx) * Math.min(1, dt * 12)
    fy += (ny - fy) * Math.min(1, dt * 12)
    fuerza += (dentro - fuerza) * Math.min(1, dt * 6)

    const vaiven = limitar((t - 1.2) / 2)
    grupo.rotation.y = vaiven * 0.05 * Math.sin(t * 0.31) + sx * 0.24 + disp * 0.85
    grupo.rotation.x = vaiven * 0.03 * Math.sin(t * 0.23 + 1) - sy * 0.18 - disp * 0.22

    vida = Math.min(1, vida + dt / 0.6)
    u.uT.value = t
    u.uDisp.value = disp
    u.uVida.value = vida
    u.uFuerza.value = fuerza
    u.uP.value.set(fx * 0.5, fy * 0.5)
    renderer.render(escena, camara)
  }

  const elegir = () => {
    if (terminado) return
    const nuevo = anfitriones.findIndex((a) => visibles.has(a.el))
    if (nuevo === activo) return
    if (activo >= 0) anfitriones[activo].el.classList.remove('con-3d')
    activo = nuevo
    if (activo < 0) {
      cancelAnimationFrame(idCuadro)
      idCuadro = 0
      return
    }
    const a = anfitriones[activo]
    a.el.appendChild(lienzo)
    medir()
    disp = dispersion(a)
    vida = 0
    a.el.classList.add('con-3d')
    if (!idCuadro) {
      antes = performance.now()
      idCuadro = requestAnimationFrame(cuadro)
    }
  }

  const alMover = (e) => { px = e.clientX; py = e.clientY }
  const alSoltar = (e) => { if (e.pointerType !== 'mouse') px = py = null }
  const alSalir = (e) => { if (!e.relatedTarget) px = py = null }
  addEventListener('pointermove', alMover, { passive: true })
  addEventListener('pointerup', alSoltar, { passive: true })
  addEventListener('pointercancel', alSoltar, { passive: true })
  document.addEventListener('pointerout', alSalir, { passive: true })
  lienzo.addEventListener('webglcontextlost', (e) => { e.preventDefault(); descartar(false) })

  const observador = new IntersectionObserver((entradas) => {
    entradas.forEach((e) => (e.isIntersecting ? visibles.add(e.target) : visibles.delete(e.target)))
    elegir()
  }, { rootMargin: '80px' })
  const tamano = new ResizeObserver(medir)
  anfitriones.forEach((a) => { observador.observe(a.el); tamano.observe(a.el) })

  return { detener: () => descartar(false) }
}
