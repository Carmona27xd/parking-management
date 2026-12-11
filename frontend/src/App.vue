<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { parkingRequest } from './api'
import { accountRequest, currentSession, login, logout, resetCsrf, type Session } from './auth'

interface Stay {
  id: number
  plate: string
  enteredAt: string
  exitedAt: string | null
  amount: number | null
}

interface Dashboard {
  capacity: number
  hourlyRate: number
  active: Stay[]
  recent: Stay[]
}

const dashboard = ref<Dashboard>()
const plate = ref('')
const busy = ref(false)
const error = ref('')
const notice = ref('')
const session = ref<Session>()
const username = ref('')
const password = ref('')
const accounts = ref<{ id: number; username: string; role: string }[]>([])
const audit = ref<{ id: number; occurred_at: string; actor: string; action: string; target_user_id: number | null; target_stay_id: number | null }[]>([])
const newUsername = ref('')
const newPassword = ref('')
const newRole = ref('OPERATOR')

function expireSession() {
  resetCsrf()
  session.value = undefined; dashboard.value = undefined; accounts.value = []; audit.value = []
  plate.value = ''; password.value = ''; newPassword.value = ''; newUsername.value = ''
}

async function loadAdmin() {
  if (session.value?.role !== 'ADMIN') return
  accounts.value = await accountRequest('/admin/users')
  audit.value = await accountRequest('/admin/audit')
}

function signIn() {
  return run(async () => {
    await login(username.value, password.value)
    password.value = ''
    session.value = await currentSession()
    await refresh()
    await loadAdmin()
  })
}

function signOut() {
  return run(async () => { await logout(); expireSession() })
}

function createAccount() {
  return run(async () => {
    await accountRequest('/admin/users', { username: newUsername.value, password: newPassword.value, role: newRole.value })
    newUsername.value = ''; newPassword.value = ''
    notice.value = 'Usuario creado.'
    await loadAdmin()
  })
}
const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })
const date = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short' })

async function refresh() {
  dashboard.value = await parkingRequest<Dashboard>()
}

async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await action()
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : 'Ocurrió un error.'
  } finally {
    busy.value = false
  }
}

function registerEntry() {
  return run(async () => {
    const stay = await parkingRequest<Stay>('/stays', { plate: plate.value })
    plate.value = ''
    notice.value = 'Entrada registrada para ' + stay.plate + '.'
    await refresh()
    await loadAdmin()
  })
}

function registerExit(id: number) {
  return run(async () => {
    const stay = await parkingRequest<Stay>('/stays/' + id + '/exit', {})
    notice.value = 'Salida de ' + stay.plate + ' registrada. Total: ' + money.format(stay.amount ?? 0) + ' MXN.'
    await refresh()
    await loadAdmin()
  })
}

onMounted(() => {
  window.addEventListener('session-expired', expireSession)
  return run(async () => {
    session.value = await currentSession()
    if (session.value) { await refresh(); await loadAdmin() }
  })
})
onUnmounted(() => window.removeEventListener('session-expired', expireSession))
</script>

<template>
  <header class="topbar"><div class="shell brand"><span aria-hidden="true">P</span> Estacionamiento</div></header>
  <main class="shell">
    <h1>Operación</h1>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <p v-if="notice" class="message notice" role="status">{{ notice }}</p>
    <section v-if="!session && !busy" class="panel">
      <h2>Iniciar sesión</h2>
      <form @submit.prevent="signIn">
        <label for="username">Usuario</label>
        <input id="username" v-model="username" autocomplete="username" required maxlength="80">
        <label for="password">Contraseña</label>
        <input id="password" v-model="password" type="password" autocomplete="current-password" required>
        <button :disabled="busy">Iniciar sesión</button>
      </form>
    </section>
    <p v-if="session">{{ session.username }} · {{ session.role }} <button :disabled="busy" @click="signOut">Cerrar sesión</button></p>
    <template v-if="dashboard">
      <div class="summary">
        <div><span>Lugares disponibles</span><strong>{{ dashboard.capacity - dashboard.active.length }}</strong></div>
        <div><span>Ocupación</span><strong>{{ dashboard.active.length }} / {{ dashboard.capacity }}</strong></div>
        <div><span>Tarifa por hora iniciada</span><strong>{{ money.format(dashboard.hourlyRate) }} <small>MXN</small></strong></div>
      </div>
      <section class="panel">
        <h2>Registrar entrada</h2>
        <form @submit.prevent="registerEntry">
          <label for="plate">Placa</label>
          <div class="entry-fields">
            <input id="plate" v-model.trim="plate" maxlength="20" placeholder="ABC-123" autocomplete="off" required>
            <button :disabled="busy || dashboard.active.length >= dashboard.capacity">Registrar entrada</button>
          </div>
          <p v-if="dashboard.active.length >= dashboard.capacity" class="muted">El estacionamiento está lleno.</p>
        </form>
      </section>
      <section v-if="session?.role === 'ADMIN'" class="panel">
        <h2>Usuarios</h2>
        <form @submit.prevent="createAccount">
          <label for="new-user">Nuevo usuario</label>
          <input id="new-user" v-model="newUsername" required pattern="[A-Za-z0-9._-]{3,80}" autocomplete="off">
          <label for="new-password">Contraseña (mínimo 12 caracteres)</label>
          <input id="new-password" v-model="newPassword" required minlength="12" type="password" autocomplete="new-password">
          <label for="new-role">Rol</label>
          <select id="new-role" v-model="newRole"><option value="OPERATOR">Operador</option><option value="MANAGER">Encargado</option><option value="ADMIN">Administrador</option></select>
          <button :disabled="busy">Crear usuario</button>
        </form>
        <ul><li v-for="account in accounts" :key="account.id">{{ account.username }} · {{ account.role }}</li></ul>
        <h2>Auditoría reciente</h2>
        <p v-if="!audit.length" class="muted">Sin movimientos.</p>
        <div v-else class="table-wrap"><table>
          <thead><tr><th>Fecha</th><th>Responsable</th><th>Acción</th><th>Referencia</th></tr></thead>
          <tbody><tr v-for="event in audit" :key="event.id"><td>{{ date.format(new Date(event.occurred_at)) }}</td><td>{{ event.actor }}</td><td>{{ ({ USER_CREATED: 'Usuario creado', STAY_ENTERED: 'Entrada registrada', STAY_EXITED: 'Salida registrada' } as Record<string, string>)[event.action] ?? event.action }}</td><td>{{ event.target_stay_id ? 'Estancia ' + event.target_stay_id : 'Usuario ' + event.target_user_id }}</td></tr></tbody>
        </table></div>
      </section>
      <section class="panel">
        <h2>Vehículos dentro</h2>
        <p v-if="!dashboard.active.length" class="muted">No hay vehículos estacionados.</p>
        <div v-else class="table-wrap">
          <table>
            <thead><tr><th>Placa</th><th>Entrada</th><th>Acción</th></tr></thead>
            <tbody>
              <tr v-for="stay in dashboard.active" :key="stay.id">
                <td><strong class="plate">{{ stay.plate }}</strong></td>
                <td>{{ date.format(new Date(stay.enteredAt)) }}</td>
                <td><button class="secondary" :disabled="busy" @click="registerExit(stay.id)"
                  :aria-label="'Registrar salida de ' + stay.plate">Registrar salida</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section class="panel">
        <h2>Salidas recientes</h2>
        <p v-if="!dashboard.recent.length" class="muted">Aún no hay salidas registradas.</p>
        <div v-else class="table-wrap">
          <table>
            <thead><tr><th>Placa</th><th>Salida</th><th>Importe</th></tr></thead>
            <tbody>
              <tr v-for="stay in dashboard.recent" :key="stay.id">
                <td><strong class="plate">{{ stay.plate }}</strong></td>
                <td>{{ stay.exitedAt && date.format(new Date(stay.exitedAt)) }}</td>
                <td>{{ stay.amount !== null && money.format(stay.amount) }} MXN</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
    <p v-else-if="busy" role="status">Cargando estacionamiento…</p>
    <button v-else-if="session" @click="run(refresh)">Reintentar</button>
  </main>
</template>
