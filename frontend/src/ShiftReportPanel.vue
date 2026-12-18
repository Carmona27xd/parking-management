<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { accountRequest } from './admin'
import { money, type Shift } from './cash'
import { downloadCsv } from './downloadCsv'
interface Cashier { id: number; username: string; active: boolean }
interface Totals { shiftCount: number; paymentCount: number; cashTotal: number; cardTotal: number; openingCash: number
  expectedCash: number; countedCash: number; difference: number; shortage: number; surplus: number }
interface Report { from: string; to: string; cashierId: number | null; timeZone: string; totals: Totals
  items: Shift[]; page: number; pageSize: number; totalPages: number }
const props = defineProps<{ revision: number }>()
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const start = new Date(today + 'T12:00:00Z'); start.setUTCDate(start.getUTCDate() - 29)
const from = ref(start.toISOString().slice(0, 10))
const to = ref(today)
const cashierId = ref('')
const pageSize = ref(20)
const cashiers = ref<Cashier[]>([])
const data = ref<Report>()
const busy = ref(false)
const error = ref('')
const exporting = ref(false)
let applied = { from: from.value, to: to.value, cashierId: '', pageSize: 20 }
let pendingPage: number | undefined
const dateTime = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Mexico_City' })
const date = (value: string) => value.split('-').reverse().join('/')
const time = (value: string) => dateTime.format(new Date(value))
const selectedCashier = computed(() => data.value?.cashierId == null ? 'Todos los cajeros' : cashiers.value.find(c => c.id === data.value!.cashierId)?.username ?? `Cajero #${data.value.cashierId}`)
async function load(page: number) {
  if (busy.value) { pendingPage = page; return }
  busy.value = true; error.value = ''
  try {
    const query = new URLSearchParams({ ...applied, page: String(page), pageSize: String(applied.pageSize) })
    const [options, report] = await Promise.all([
      accountRequest<Cashier[]>('/reports/cashiers'), accountRequest<Report>('/reports/shifts?' + query),
    ])
    cashiers.value = options; data.value = report
  } catch (failure) {
    data.value = undefined
    error.value = failure instanceof Error ? failure.message : 'No se pudo consultar los cierres.'
  } finally {
    busy.value = false
    if (pendingPage !== undefined) { const next = pendingPage; pendingPage = undefined; void load(next) }
  }
}
function search() {
  const days = (Date.parse(to.value + 'T00:00:00Z') - Date.parse(from.value + 'T00:00:00Z')) / 86400000 + 1
  if (!Number.isFinite(days) || days < 1 || days > 366) {
    error.value = 'Selecciona un rango de 1 a 366 días, con desde anterior o igual a hasta.'
    return
  }
  applied = { from: from.value, to: to.value, cashierId: cashierId.value, pageSize: pageSize.value }
  return load(1)
}
onMounted(() => load(1))
async function exportCsv() {
  if (busy.value || exporting.value || !data.value) return
  exporting.value = true; error.value = ''
  const filters = { from: data.value.from, to: data.value.to, cashierId: data.value.cashierId == null ? '' : String(data.value.cashierId) }
  try { await downloadCsv('/reports/shifts.csv?' + new URLSearchParams(filters), 'cierres-caja.csv') }
  catch (failure) { error.value = failure instanceof Error ? failure.message : 'No se pudo descargar el CSV.' }
  finally { exporting.value = false }
}
watch(() => props.revision, () => load(data.value?.page ?? 1))
</script>

<template>
  <section class="panel shift-report-panel">
    <h2>Cierres de caja</h2>
    <p>Consulta turnos cerrados de todos los cajeros. Las fechas filtran el cierre en Ciudad de México; el día hasta se incluye completo.</p>
    <form class="history-filters" @submit.prevent="search">
      <div><label for="shifts-from">Cierres desde</label><input id="shifts-from" v-model="from" type="date" min="0001-01-01" max="9998-12-31" required :disabled="busy"></div>
      <div><label for="shifts-to">Cierres hasta</label><input id="shifts-to" v-model="to" type="date" min="0001-01-01" max="9998-12-31" required :disabled="busy"></div>
      <div><label for="shifts-cashier">Cajero</label><select id="shifts-cashier" v-model="cashierId" :disabled="busy"><option value="">Todos</option><option v-for="cashier in cashiers" :key="cashier.id" :value="String(cashier.id)">{{ cashier.username }}{{ cashier.active ? '' : ' (inactivo)' }}</option></select></div>
      <div><label for="shifts-size">Por página</label><select id="shifts-size" v-model.number="pageSize" :disabled="busy"><option :value="10">10</option><option :value="20">20</option><option :value="50">50</option></select></div>
      <button :disabled="busy">Consultar cierres</button>
    </form>
    <p><button class="secondary" :disabled="busy || exporting || !data" @click="exportCsv">{{ exporting ? 'Descargando…' : 'Descargar cierres CSV' }}</button> Todos los cierres de los filtros aplicados, en todas las páginas.</p>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">Consultando cierres…</p>
    <template v-if="data">
      <p>{{ date(data.from) }} – {{ date(data.to) }} · {{ selectedCashier }} · {{ data.timeZone }}</p>
      <div class="summary">
        <div><span>Cierres</span><strong>{{ data.totals.shiftCount }}</strong><span>{{ data.totals.paymentCount }} pagos</span></div>
        <div><span>Cobros en efectivo (MXN)</span><strong>{{ money(data.totals.cashTotal) }}</strong></div>
        <div><span>Cobros con tarjeta (MXN)</span><strong>{{ money(data.totals.cardTotal) }}</strong></div>
      </div>
      <p>Fondos iniciales: {{ money(data.totals.openingCash) }} · Efectivo esperado: {{ money(data.totals.expectedCash) }} · Contado: {{ money(data.totals.countedCash) }} MXN</p>
      <p><strong>Faltantes: {{ money(data.totals.shortage) }} · Sobrantes: {{ money(data.totals.surplus) }} · Diferencia neta: {{ money(data.totals.difference) }} MXN</strong></p>
      <p class="muted">Los totales abarcan todos los cierres filtrados, no solo esta página. Cada cierre incluye todos los cobros de su turno, aunque se hayan realizado otro día.</p>
      <p v-if="!data.items.length" role="status">No hay cierres para estos filtros.</p>
      <template v-else>
        <div class="table-wrap"><table>
          <thead><tr><th>Turno</th><th>Cajero</th><th>Apertura</th><th>Cierre</th><th>Fondo</th><th>Pagos</th><th>Efectivo</th><th>Tarjeta</th><th>Esperado</th><th>Contado</th><th>Diferencia</th></tr></thead>
          <tbody><tr v-for="shift in data.items" :key="shift.id"><td>#{{ shift.id }}</td><td>{{ shift.username }}</td><td>{{ time(shift.openedAt) }}</td><td>{{ time(shift.closedAt!) }}</td><td>{{ money(shift.openingCash) }}</td><td>{{ shift.paymentCount }}</td><td>{{ money(shift.cashTotal) }}</td><td>{{ money(shift.cardTotal) }}</td><td>{{ money(shift.expectedCash) }}</td><td>{{ money(shift.countedCash ?? 0) }}</td><td>{{ money(shift.difference ?? 0) }}</td></tr></tbody>
        </table></div>
        <nav class="history-pagination" aria-label="Paginación de cierres">
          <button class="secondary" :disabled="busy || data.page <= 1" @click="load(data.page - 1)">Anterior</button>
          <span>Página {{ data.page }} de {{ data.totalPages }}</span>
          <button class="secondary" :disabled="busy || data.page >= data.totalPages" @click="load(data.page + 1)">Siguiente</button>
        </nav>
      </template>
    </template>
    <button v-else-if="error" class="secondary" :disabled="busy" @click="load(1)">Reintentar cierres</button>
  </section>
</template>
