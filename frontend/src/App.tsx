import type { FormEvent, RefObject } from 'react'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import heroImg from './assets/hero.png'
type ModuleKey = 'registro' | 'reconocimiento' | 'accesos' | 'usuarios'
type UserStatus = 'active' | 'inactive'
type AccessDecision = 'granted' | 'denied' | 'unknown' | 'error'
type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

type User = {
  id: number
  fullName: string
  documentId: string | null
  faceLabel: string
  status: UserStatus
  faceSampleCount: number
  notes: string | null
  createdAt: string
  updatedAt: string
}

type AccessLog = {
  id: number
  userId: number | null
  fullName: string | null
  faceLabel: string | null
  confidence: number | null
  decision: AccessDecision
  source: string
  message: string | null
  createdAt: string
}

type RecognitionResponse = {
  recognition: {
    status: 'recognized' | 'unknown'
    label: string | null
    confidence: number | null
    message?: string | null
  }
  result: {
    decision: AccessDecision
    message: string
    user: { id: number; fullName: string } | null
    label: string | null
    confidence: number | null
  }
}

type Feedback = {
  tone: Tone
  title: string
  detail: string
}

const apiBaseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api'

const modules: Array<{ key: ModuleKey; label: string; icon: string; description: string }> = [
  { key: 'registro', label: 'Registro facial', icon: 'pi-id-card', description: 'Alta y entrenamiento' },
  { key: 'reconocimiento', label: 'Reconocimiento', icon: 'pi-camera', description: 'Validacion en vivo' },
  { key: 'accesos', label: 'Accesos', icon: 'pi-history', description: 'Historial de ingresos' },
  { key: 'usuarios', label: 'Usuarios', icon: 'pi-users', description: 'Permisos activos' },
]

async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  })

  if (!response.ok) {
    const payload = await response.json().catch(() => ({ error: 'Error de conexion' }))
    throw new Error(payload.error ?? 'Error de conexion')
  }

  if (response.status === 204) return undefined as T
  return response.json()
}

function formatDate(value: string | null) {
  if (!value) return 'Sin datos'
  return new Intl.DateTimeFormat('es-BO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function decisionLabel(decision: AccessDecision) {
  const labels: Record<AccessDecision, string> = {
    granted: 'Acceso liberado',
    denied: 'No tienes acceso',
    unknown: 'Sin registro',
    error: 'Problema de reconocimiento',
  }
  return labels[decision]
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function openCamera(videoRef: RefObject<HTMLVideoElement | null>) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('El navegador no permite usar la camara')
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      facingMode: 'user',
    },
  })

  if (videoRef.current) {
    videoRef.current.srcObject = stream
    await videoRef.current.play()
  }

  return stream
}

function stopCamera(stream: MediaStream | null, videoRef: RefObject<HTMLVideoElement | null>) {
  if (!stream) return
  stream.getTracks().forEach((track) => track.stop())
  if (videoRef.current) videoRef.current.srcObject = null
}

function captureFrame(video: HTMLVideoElement) {
  if (!video.videoWidth || !video.videoHeight) throw new Error('La camara aun no tiene imagen')
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No se pudo leer la imagen de la camara')
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.82)
}

function CameraPreview({
  videoRef,
  active,
  feedback,
  onStart,
  onStop,
  startDisabled,
  stopDisabled,
}: {
  videoRef: RefObject<HTMLVideoElement | null>
  active: boolean
  feedback: Feedback
  onStart: () => void
  onStop: () => void
  startDisabled?: boolean
  stopDisabled?: boolean
}) {
  return (
    <section className="cameraSurface" aria-label="Vista de camara">
      <div className="cameraFrame">
        <video ref={videoRef} autoPlay muted playsInline />
        {!active && (
          <div className="cameraEmpty">
            <i className="pi pi-video" />
            <strong>Camara detenida</strong>
            <span>Inicia la camara para ver el encuadre real.</span>
          </div>
        )}
        <div className="faceGuide" aria-hidden="true">
          <span />
        </div>
      </div>
      <div className={`feedbackBox ${feedback.tone}`} role="status" aria-live="polite">
        <strong>{feedback.title}</strong>
        <span>{feedback.detail}</span>
      </div>
      <div className="cameraActions">
        <button type="button" onClick={onStart} disabled={startDisabled || active}>
          <i className="pi pi-video" />Iniciar camara
        </button>
        <button type="button" onClick={onStop} disabled={stopDisabled || !active}>
          <i className="pi pi-stop" />Detener
        </button>
      </div>
    </section>
  )
}

function RegistrationModule({ onSaved }: { onSaved: () => Promise<void> }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [fullName, setFullName] = useState('')
  const [documentId, setDocumentId] = useState('')
  const [notes, setNotes] = useState('')
  const [samples, setSamples] = useState(50)
  const [progress, setProgress] = useState(0)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>({
    tone: 'neutral',
    title: 'Prepara el registro',
    detail: 'Inicia la camara y centra el rostro dentro de la guia.',
  })

  useEffect(() => () => stopCamera(stream, videoRef), [stream])

  async function start() {
    try {
      const nextStream = await openCamera(videoRef)
      setStream(nextStream)
      setFeedback({ tone: 'info', title: 'Camara lista', detail: 'Mira al frente, con buena luz y el rostro dentro de la guia.' })
    } catch (error) {
      setFeedback({ tone: 'danger', title: 'Problema con la camara', detail: error instanceof Error ? error.message : String(error) })
    }
  }

  function stop() {
    stopCamera(stream, videoRef)
    setStream(null)
    setFeedback({ tone: 'neutral', title: 'Camara detenida', detail: 'Puedes iniciar la camara cuando vayas a registrar un rostro.' })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!videoRef.current || !stream) {
      setFeedback({ tone: 'warning', title: 'Camara requerida', detail: 'Inicia la camara para capturar las muestras del rostro.' })
      return
    }

    setBusy(true)
    setProgress(0)
    setFeedback({ tone: 'info', title: 'Capturando muestras', detail: 'Mantente centrado mientras se toman las imagenes.' })

    try {
      const images: string[] = []
      for (let index = 0; index < samples; index += 1) {
        images.push(captureFrame(videoRef.current))
        setProgress(Math.round(((index + 1) / samples) * 70))
        await delay(45)
      }

      setFeedback({ tone: 'info', title: 'Entrenando rostro', detail: 'Procesando muestras y actualizando el modelo facial.' })
      const result = await apiRequest<{ samples: number }>('/users/register-face', {
        method: 'POST',
        body: JSON.stringify({ fullName, documentId: documentId || null, notes: notes || null, images }),
      })

      setProgress(100)
      setFullName('')
      setDocumentId('')
      setNotes('')
      setFeedback({ tone: 'success', title: 'Registro completado', detail: `${result.samples} muestras validas guardadas.` })
      await onSaved()
    } catch (error) {
      setFeedback({ tone: 'danger', title: 'No se pudo entrenar', detail: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="modulePage">
      <header className="moduleHeader">
        <div>
          <span className="sectionLabel">Modulo de registro</span>
          <h1>Registrar y entrenar rostro</h1>
          <p>Primero encuadra el rostro en la camara. Luego llena los datos y entrena el acceso.</p>
        </div>
      </header>

      <div className="registrationLayout">
        <CameraPreview
          videoRef={videoRef}
          active={Boolean(stream)}
          feedback={feedback}
          onStart={start}
          onStop={stop}
          startDisabled={busy}
          stopDisabled={busy}
        />

        <form className="dataPanel" onSubmit={submit}>
          <div className="panelTitle">
            <i className="pi pi-user-plus" />
            <div>
              <strong>Datos del usuario</strong>
              <span>Esta informacion queda asociada al entrenamiento facial.</span>
            </div>
          </div>
          <label>
            Nombre completo
            <input value={fullName} onChange={(event) => setFullName(event.target.value)} required minLength={2} />
          </label>
          <label>
            Documento
            <input value={documentId} onChange={(event) => setDocumentId(event.target.value)} />
          </label>
          <label>
            Cantidad de muestras
            <input type="number" min={20} max={220} value={samples} onChange={(event) => setSamples(Number(event.target.value))} />
          </label>
          <label>
            Observaciones
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={4} />
          </label>
          <div className="progressArea">
            <div><span>Progreso</span><strong>{progress}%</strong></div>
            <progress value={progress} max={100} />
          </div>
          <button className="ctaButton" disabled={busy || !stream}>
            <i className="pi pi-bolt" />Capturar y entrenar
          </button>
        </form>
      </div>
    </section>
  )
}

function RecognitionModule({ onAccessEvent }: { onAccessEvent: () => Promise<void> }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const runningRef = useRef(false)
  const recognizingRef = useRef(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [running, setRunning] = useState(false)
  const [lastUser, setLastUser] = useState<string>('Sin lectura')
  const [feedback, setFeedback] = useState<Feedback>({
    tone: 'neutral',
    title: 'Camara detenida',
    detail: 'Inicia la camara para validar accesos en vivo.',
  })

  useEffect(() => () => stopCamera(stream, videoRef), [stream])

  useEffect(() => {
    runningRef.current = running
    if (!running) return

    async function tick() {
      if (!runningRef.current || recognizingRef.current || !videoRef.current) return
      recognizingRef.current = true
      setFeedback({ tone: 'info', title: 'Reconociendo...', detail: 'Analizando el rostro frente a la camara.' })

      try {
        const image = captureFrame(videoRef.current)
        const response = await apiRequest<RecognitionResponse>('/access/recognize-frame', {
          method: 'POST',
          body: JSON.stringify({ image }),
        })
        const name = response.result.user?.fullName ?? response.result.label ?? 'Sin registro'
        setLastUser(name)

        if (response.result.decision === 'granted') {
          setFeedback({ tone: 'success', title: 'Acceso liberado', detail: `${name} puede ingresar.` })
          await onAccessEvent()
          await delay(5500)
        } else if (response.recognition.confidence === null) {
          setFeedback({ tone: 'warning', title: 'Problema de reconocimiento', detail: response.recognition.message ?? 'No se detecto un rostro claro.' })
        } else if (response.result.decision === 'error') {
          setFeedback({ tone: 'danger', title: 'Problema de reconocimiento', detail: response.result.message })
        } else {
          setFeedback({ tone: 'danger', title: 'No tienes acceso', detail: response.result.user ? `${name} no tiene acceso activo.` : 'Rostro no registrado en el sistema.' })
        }
      } catch (error) {
        setFeedback({ tone: 'danger', title: 'Problema de reconocimiento', detail: error instanceof Error ? error.message : String(error) })
      } finally {
        recognizingRef.current = false
      }
    }

    tick()
    const interval = window.setInterval(tick, 1400)
    return () => window.clearInterval(interval)
  }, [running, onAccessEvent])

  async function start() {
    try {
      const nextStream = await openCamera(videoRef)
      setStream(nextStream)
      setRunning(true)
      setFeedback({ tone: 'info', title: 'Reconociendo...', detail: 'Mantente frente a la camara para validar el acceso.' })
    } catch (error) {
      setFeedback({ tone: 'danger', title: 'Problema con la camara', detail: error instanceof Error ? error.message : String(error) })
    }
  }

  function stop() {
    setRunning(false)
    stopCamera(stream, videoRef)
    setStream(null)
    setFeedback({ tone: 'neutral', title: 'Camara detenida', detail: 'El reconocimiento en vivo esta detenido.' })
  }

  return (
    <section className="modulePage">
      <header className="moduleHeader splitHeader">
        <div>
          <span className="sectionLabel">Modulo de acceso</span>
          <h1>Reconocimiento en vivo</h1>
          <p>La misma camara que ves en pantalla se usa para validar el rostro y decidir el acceso.</p>
        </div>
        <div className={`statePill ${running ? 'success' : 'neutral'}`}><i className="pi pi-circle-fill" />{running ? 'Activo' : 'Detenido'}</div>
      </header>

      <div className="recognitionLayout">
        <CameraPreview
          videoRef={videoRef}
          active={Boolean(stream)}
          feedback={feedback}
          onStart={start}
          onStop={stop}
        />
        <aside className="decisionPanel">
          <div className={`decisionHero ${feedback.tone}`} role="alert" aria-live="assertive">
            <i className={`pi ${feedback.tone === 'success' ? 'pi-lock-open' : feedback.tone === 'danger' ? 'pi-ban' : feedback.tone === 'warning' ? 'pi-exclamation-triangle' : 'pi-search'}`} />
            <strong>{feedback.title}</strong>
            <span>{feedback.detail}</span>
          </div>
          <div className="infoList">
            <div><span>Ultima persona</span><strong>{lastUser}</strong></div>
            <div><span>Origen</span><strong>Camara web</strong></div>
            <div><span>Respuesta esperada</span><strong>Acceso liberado / No tienes acceso</strong></div>
          </div>
        </aside>
      </div>
    </section>
  )
}

function AccessLogsModule({ logs }: { logs: AccessLog[] }) {
  const [query, setQuery] = useState('')
  const [decision, setDecision] = useState<'all' | AccessDecision>('all')
  const deferredQuery = useDeferredValue(query.trim().toLowerCase())

  const filteredLogs = useMemo(() => logs.filter((log) => {
    const matchesDecision = decision === 'all' || log.decision === decision
    const haystack = `${log.fullName ?? ''} ${log.faceLabel ?? ''} ${log.message ?? ''}`.toLowerCase()
    return matchesDecision && haystack.includes(deferredQuery)
  }), [logs, deferredQuery, decision])

  return (
    <section className="modulePage">
      <header className="moduleHeader splitHeader">
        <div>
          <span className="sectionLabel">Modulo de accesos</span>
          <h1>Registro de ingresos</h1>
          <p>Consulta quien accedio, a que hora y que decision tomo el sistema.</p>
        </div>
        <div className="toolbar">
          <label className="searchBox"><i className="pi pi-search" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar persona" /></label>
          <select value={decision} onChange={(event) => setDecision(event.target.value as 'all' | AccessDecision)}>
            <option value="all">Todas</option>
            <option value="granted">Liberado</option>
            <option value="denied">Denegado</option>
            <option value="unknown">Sin registro</option>
            <option value="error">Error</option>
          </select>
        </div>
      </header>

      <div className="tablePanel">
        <table>
          <thead>
            <tr>
              <th>Hora</th>
              <th>Persona</th>
              <th>Decision</th>
              <th>Confianza</th>
              <th>Detalle</th>
            </tr>
          </thead>
          <tbody>
            {filteredLogs.map((log) => (
              <tr key={log.id}>
                <td>{formatDate(log.createdAt)}</td>
                <td><strong>{log.fullName ?? log.faceLabel ?? 'Sin registro'}</strong><span>{log.source}</span></td>
                <td><span className={`statePill ${log.decision}`}>{decisionLabel(log.decision)}</span></td>
                <td>{log.confidence ? Math.round(log.confidence) : 'Sin dato'}</td>
                <td>{log.message ?? 'Sin detalle'}</td>
              </tr>
            ))}
            {filteredLogs.length === 0 && <tr><td colSpan={5} className="emptyState">Sin eventos para mostrar</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function UsersModule({ users, onChanged }: { users: User[]; onChanged: () => Promise<void> }) {
  const [busyId, setBusyId] = useState<number | null>(null)
  const activeCount = users.filter((user) => user.status === 'active').length

  async function runUserAction(user: User, action: 'toggle' | 'delete') {
    setBusyId(user.id)
    try {
      if (action === 'toggle') {
        await apiRequest(`/users/${user.id}/access`, {
          method: 'PATCH',
          body: JSON.stringify({ active: user.status !== 'active' }),
        })
      } else {
        await apiRequest(`/users/${user.id}`, { method: 'DELETE' })
      }
      await onChanged()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="modulePage">
      <header className="moduleHeader splitHeader">
        <div>
          <span className="sectionLabel">Modulo de usuarios</span>
          <h1>Personas registradas</h1>
          <p>Activa o retira acceso sin borrar el historial de eventos.</p>
        </div>
        <div className="summaryStrip"><strong>{activeCount}</strong><span>activos de {users.length}</span></div>
      </header>

      <div className="userGrid">
        {users.map((user) => (
          <article className="userCard" key={user.id}>
            <div className="userAvatar"><i className="pi pi-user" /></div>
            <div className="userInfo">
              <strong>{user.fullName}</strong>
              <span>{user.documentId ?? 'Sin documento'}</span>
              <small>{user.faceSampleCount} muestras faciales</small>
            </div>
            <span className={`statePill ${user.status}`}>{user.status === 'active' ? 'Activo' : 'Sin acceso'}</span>
            <div className="userActions">
              <button type="button" onClick={() => runUserAction(user, 'toggle')} disabled={busyId === user.id}>
                <i className={`pi ${user.status === 'active' ? 'pi-ban' : 'pi-check'}`} />{user.status === 'active' ? 'Desactivar' : 'Activar'}
              </button>
              <button type="button" className="dangerButton" onClick={() => runUserAction(user, 'delete')} disabled={busyId === user.id}>
                <i className="pi pi-trash" />Eliminar
              </button>
            </div>
          </article>
        ))}
        {users.length === 0 && <div className="emptyPanel">Aun no hay usuarios registrados. Usa el modulo de registro facial.</div>}
      </div>
    </section>
  )
}

function App() {
  const [activeModule, setActiveModule] = useState<ModuleKey>('registro')
  const [users, setUsers] = useState<User[]>([])
  const [logs, setLogs] = useState<AccessLog[]>([])
  const [globalError, setGlobalError] = useState<string | null>(null)

  async function refresh() {
    const [usersResponse, logsResponse] = await Promise.all([
      apiRequest<{ users: User[] }>('/users'),
      apiRequest<{ logs: AccessLog[] }>('/access/logs?limit=180'),
    ])
    setUsers(usersResponse.users)
    setLogs(logsResponse.logs)
    setGlobalError(null)
  }

  useEffect(() => {
    refresh().catch((error) => setGlobalError(error instanceof Error ? error.message : String(error)))
    const interval = window.setInterval(() => {
      refresh().catch((error) => setGlobalError(error instanceof Error ? error.message : String(error)))
    }, 4500)
    return () => window.clearInterval(interval)
  }, [])

  const activeMeta = modules.find((item) => item.key === activeModule) ?? modules[0]

  return (
    <main className="appShell">
      <aside className="appSidebar">
        <div className="appBrand">
          <span><img src={heroImg} alt="ProjectIA" className="brandLogo" /></span>
          <div>
            <strong>ProjectIA</strong>
            <small>Control de acceso</small>
          </div>
        </div>
        <nav aria-label="Modulos del sistema">
          {modules.map((item) => (
            <button key={item.key} className={activeModule === item.key ? 'active' : ''} onClick={() => setActiveModule(item.key)}>
              <i className={`pi ${item.icon}`} />
              <span>{item.label}<small>{item.description}</small></span>
            </button>
          ))}
        </nav>
      </aside>

      <section className="appContent">
        <div className="mobileHeader">
          <strong>{activeMeta.label}</strong>
          <span>{activeMeta.description}</span>
        </div>
        {globalError && <div className="globalAlert" role="alert"><i className="pi pi-exclamation-triangle" />{globalError}</div>}
        {activeModule === 'registro' && <RegistrationModule onSaved={refresh} />}
        {activeModule === 'reconocimiento' && <RecognitionModule onAccessEvent={refresh} />}
        {activeModule === 'accesos' && <AccessLogsModule logs={logs} />}
        {activeModule === 'usuarios' && <UsersModule users={users} onChanged={refresh} />}
      </section>
    </main>
  )
}

export default App