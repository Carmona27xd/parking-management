<script setup lang="ts">
import { vehicleLabel, type VehicleDetails } from './vehicle'
import { computed, nextTick, onMounted, ref } from 'vue'
import { parkingRequest } from './api'
import { accountRequest } from './admin'
import type { SessionUser } from './auth'
import ConfigPanel from './ConfigPanel.vue'
import CashPanel from './CashPanel.vue'
import CheckoutPanel from './CheckoutPanel.vue'
import ReceiptPanel from './ReceiptPanel.vue'
import HistoryPanel from './HistoryPanel.vue'
import RevenuePanel from './RevenuePanel.vue'
import ShiftReportPanel from './ShiftReportPanel.vue'
import type { Checkout, Receipt } from './cash'
const props = defineProps<{ user?: SessionUser }>()
const canViewRevenue = computed(() => props.user?.roles.some(role => role === 'ADMIN' || role === 'MANAGER'))
const session = computed(() => props.user ? { username: props.user.username, role: props.user.roles.includes('ADMIN') ? 'ADMIN' : props.user.roles[0] } : undefined)

interface Stay extends VehicleDetails {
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
const emptyVehicle = () => ({ brand: '', model: '', color: '' })
const vehicle = ref(emptyVehicle())

function lookupVehicle() {
  return run(async () => {
    const found = await parkingRequest<VehicleDetails | null>('/vehicles?plate=' + encodeURIComponent(plate.value))
    if (!found?.brand) {
      notice.value = 'Sin datos previos para esta placa. Captura los datos del vehículo.'
      return
    }
    vehicle.value = { brand: found.brand, model: found.model ?? '', color: found.color ?? '' }
    notice.value = 'Revisa los datos de la visita anterior antes de registrar la entrada.'
  })
}
const busy = ref(false)
const error = ref('')
const notice = ref('')
const cashRevision = ref(0)
const historyRevision = ref(0)
const shiftReportRevision = ref(0)
function cashChanged() { shiftReportRevision.value++; return run(loadAdmin) }
const selectedStay = ref<number>()
const receipt = ref<Receipt>()
const accounts = ref<{ id: number; username: string; role: string }[]>([])
const audit = ref<{ id: number; occurred_at: string; actor: string; action: string; target_user_id: number | null; target_stay_id: number | null; target_shift_id?: number; target_config_id?: boolean; previous_config?: string; new_config?: string }[]>([])
const newUsername = ref('')
const newPassword = ref('')
const newRole = ref('OPERATOR')
const actionLabels: Record<string, string> = { USER_CREATED: 'Usuario creado', STAY_ENTERED: 'Entrada registrada', STAY_EXITED: 'Salida registrada', CONFIG_UPDATED: 'Configuración actualizada', SHIFT_OPENED: 'Turno abierto', SHIFT_CLOSED: 'Turno cerrado' }
function configDescription(value?: string) {
  if (!value) return ''
  const config = JSON.parse(value) as { capacity: number; hourlyRate: number }
  return `${config.capacity} lugares, ${money.format(config.hourlyRate)} MXN/h`
}
function configurationSaved() { return run(async () => { await refresh(); await loadAdmin() }) }

async function loadAdmin() {
  if (session.value?.role !== 'ADMIN') return
  accounts.value = await accountRequest('/admin/users')
  audit.value = await accountRequest('/admin/audit')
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
    const stay = await parkingRequest<Stay>('/stays', { plate: plate.value, ...vehicle.value })
    plate.value = ''
    vehicle.value = emptyVehicle()
    notice.value = 'Entrada registrada para ' + stay.plate + '.'
    historyRevision.value++
    await refresh()
    await loadAdmin()
  })
}

function registerExit(id: number) { receipt.value = undefined; selectedStay.value = id }
async function paymentCompleted(checkout: Checkout) {
  // Retain the committed payment even if another panel is currently refreshing.
  selectedStay.value = undefined
  receipt.value = checkout.receipt
  cashRevision.value++
  historyRevision.value++
  const stay = checkout.stay
  notice.value = 'Salida de ' + stay.plate + ' registrada. Total: ' + money.format(stay.amount ?? 0) + ' MXN.'
  try {
    await refresh()
    await loadAdmin()
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : 'El pago se guardó, pero no se pudo actualizar el panel.'
  }
}
function showReceipt(id: number) {
  return run(async () => { receipt.value = await parkingRequest<Receipt>(`/stays/${id}/receipt`) })
}

onMounted(() => run(async () => { await refresh(); await loadAdmin() }))

const page = ref('')
const sections = [
  ['entry','Registrar entrada','M14 4h6v16h-6 M3 12h13 M10 6l6 6-6 6','#13a77b'],
  ['active','Vehículos dentro','M3 17V9l3-5h12l3 5v8H3ZM3 10h18M6 14h2m8 0h2M5 17v3m14-3v3','#1687da'],
  ['cash','Mi caja','M3 7h18v14H3zM7 7V3h10v4M7 11h1m3 0h1m3 0h2M3 15h18m-10 3h2','#e89019'],
  ['recent','Salidas recientes','M10 4H4v16h6M8 12h13m-6-6 6 6-6 6','#00a1ba'],
  ['history','Historial','M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l4 2','#7762cc'],
  ['revenue','Ingresos','M4 20v-6h3v6zM11 20V9h3v11zM18 20V4h3v16z','#489d36'],
  ['shifts','Cierres de caja','M5 4h14v17H5zM9 3h6v4H9zM8 14l3 3 5-6','#287ac5'],
  ['users','Usuarios','M15 21v-2a6 6 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4q6 4 0 8m0 2q5 1 4 7','#cc6089'],
  ['audit','Auditoría','M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6','#5776bd'],
  ['config','Configuración','M3 6h4m4 0h10M3 12h11m4 0h3M3 18h4m4 0h10M7 4h4v4H7zM14 10h4v4h-4zM7 16h4v4H7z','#547c93']
] as const
const available = computed(() => sections.filter(([id]) =>
  ['users','audit','config'].includes(id) ? session.value?.role === 'ADMIN'
    : ['revenue','shifts'].includes(id) ? canViewRevenue.value : true))
function navigate(id = '') {
  page.value = id
  selectedStay.value = undefined
  receipt.value = undefined
  notice.value = ''
  nextTick(() => document.querySelector<HTMLElement>('main h1')?.focus())
}
</script>

<template>
  <main class="shell">
    <button v-if="page" class="secondary back" :disabled="busy" @click="navigate()">← Panel principal</button>
    <h1 :class="{ srOnly: page }" tabindex="-1">{{ available.find(item => item[0] === page)?.[1] ?? 'Panel principal' }}</h1>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <p v-if="notice" class="message notice" role="status">{{ notice }}</p>
    <CheckoutPanel v-if="selectedStay !== undefined" :key="selectedStay" :stay-id="selectedStay" @cancel="selectedStay = undefined" @completed="paymentCompleted" />
    <ReceiptPanel v-if="receipt" :receipt="receipt" />
    <template v-if="dashboard">
      <div v-show="page === 'cash'"><CashPanel :revision="cashRevision" @changed="cashChanged" /></div>
      <div v-show="!page" class="summary">
        <div><span>Lugares disponibles</span><strong>{{ dashboard.capacity - dashboard.active.length }}</strong></div>
        <div><span>Ocupación</span><strong>{{ dashboard.active.length }} / {{ dashboard.capacity }}</strong></div>
        <div><span>Tarifa por hora iniciada</span><strong>{{ money.format(dashboard.hourlyRate) }} <small>MXN</small></strong></div>
      </div>
      <nav v-if="!page" class="tiles" aria-label="Secciones">
        <button v-for="[id, label, path, color] in available" :key="id" :data-section="id" @click="navigate(id)">
          <span :style="{ backgroundColor: color }"><svg aria-hidden="true" viewBox="0 0 24 24"><path :d="path" /></svg></span>
          {{ label }}<b aria-hidden="true">›</b>
        </button>
      </nav>
      <section v-show="page === 'entry'" class="panel">
        <h2>Registrar entrada</h2>
        <form @submit.prevent="registerEntry">
          <label for="plate">Placa</label>
          <div class="entry-fields">
            <input id="plate" :disabled="busy" @input="vehicle = emptyVehicle()" v-model.trim="plate" maxlength="20" placeholder="ABC-123" autocomplete="off" required>
            <button type="button" class="secondary" :disabled="busy || !plate" @click="lookupVehicle">Buscar por placa</button>
          </div>
          <div class="vehicle-fields">
            <label>Marca<input id="brand" v-model.trim="vehicle.brand" maxlength="60" placeholder="Nissan" :disabled="busy" required></label>
            <label>Modelo<input id="model" v-model.trim="vehicle.model" maxlength="60" placeholder="Versa" :disabled="busy" required></label>
            <label>Color<input id="color" v-model.trim="vehicle.color" maxlength="60" placeholder="Blanco" :disabled="busy" required></label>
          </div>
          <div>
            <button :disabled="busy || selectedStay !== undefined || dashboard.active.length >= dashboard.capacity">Registrar entrada</button>
          </div>
          <p v-if="dashboard.active.length >= dashboard.capacity" class="muted">El estacionamiento está lleno.</p>
        </form>
      </section>
      <div v-show="page === 'config'"><ConfigPanel v-if="session?.role === 'ADMIN'" :capacity="dashboard.capacity" :hourly-rate="dashboard.hourlyRate" @saved="configurationSaved" /></div>
      <section v-show="page === 'users'" v-if="session?.role === 'ADMIN'" class="panel">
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
      </section>
      <section v-show="page === 'audit'" v-if="session?.role === 'ADMIN'" class="panel">
        <h2>Auditoría reciente</h2>
        <p v-if="!audit.length" class="muted">Sin movimientos.</p>
        <div v-else class="table-wrap"><table>
          <thead><tr><th>Fecha</th><th>Responsable</th><th>Acción</th><th>Referencia</th></tr></thead>
          <tbody><tr v-for="event in audit" :key="event.id"><td>{{ date.format(new Date(event.occurred_at)) }}</td><td>{{ event.actor }}</td><td>{{ actionLabels[event.action] ?? event.action }}</td><td><template v-if="event.target_config_id">{{ configDescription(event.previous_config) }} → {{ configDescription(event.new_config) }}</template><template v-else-if="event.target_shift_id">Turno #{{ event.target_shift_id }}</template><template v-else>{{ event.target_stay_id ? 'Estancia ' + event.target_stay_id : 'Usuario ' + event.target_user_id }}</template></td></tr></tbody>
        </table></div>
      </section>
      <section v-show="page === 'active'" class="panel">
        <h2>Vehículos dentro</h2>
        <p v-if="!dashboard.active.length" class="muted">No hay vehículos estacionados.</p>
        <div v-else class="table-wrap">
          <table>
            <thead><tr><th>Placa</th><th>Entrada</th><th>Acción</th></tr></thead>
            <tbody>
              <tr v-for="stay in dashboard.active" :key="stay.id">
                <td><strong class="plate">{{ stay.plate }}</strong><small class="vehicle-info">{{ vehicleLabel(stay) }}</small></td>
                <td>{{ date.format(new Date(stay.enteredAt)) }}</td>
                <td><button class="secondary" :disabled="busy || selectedStay !== undefined" @click="registerExit(stay.id)"
                  :aria-label="'Registrar salida de ' + stay.plate">Registrar salida</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section v-show="page === 'recent'" class="panel">
        <h2>Salidas recientes</h2>
        <p v-if="!dashboard.recent.length" class="muted">Aún no hay salidas registradas.</p>
        <div v-else class="table-wrap">
          <table>
            <thead><tr><th>Placa</th><th>Salida</th><th>Importe</th><th>Comprobante</th></tr></thead>
            <tbody>
              <tr v-for="stay in dashboard.recent" :key="stay.id">
                <td><strong class="plate">{{ stay.plate }}</strong><small class="vehicle-info">{{ vehicleLabel(stay) }}</small></td>
                <td>{{ stay.exitedAt && date.format(new Date(stay.exitedAt)) }}</td>
                <td>{{ stay.amount !== null && money.format(stay.amount) }} MXN</td>
                <td><button class="secondary" :disabled="busy" @click="showReceipt(stay.id)">Ver comprobante</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <div v-show="page === 'history'"><HistoryPanel :revision="historyRevision" @receipt="showReceipt" /></div>
      <div v-show="page === 'revenue'"><RevenuePanel v-if="canViewRevenue" :revision="cashRevision" /></div>
      <div v-show="page === 'shifts'"><ShiftReportPanel v-if="canViewRevenue" :revision="shiftReportRevision" /></div>
    </template>
    <p v-else-if="busy" role="status">Cargando estacionamiento…</p>
    <button v-else-if="session" @click="run(refresh)">Reintentar</button>
  </main>
</template>
