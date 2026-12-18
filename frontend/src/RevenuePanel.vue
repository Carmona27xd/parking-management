<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { accountRequest } from './admin'
import { money } from './cash'
import { downloadCsv } from './downloadCsv'

interface Totals { paymentCount: number; cashCount: number; cardCount: number; cashTotal: number; cardTotal: number; total: number }
interface Report { from: string; to: string; method: string; timeZone: string; totals: Totals; days: (Totals & { date: string })[] }
const props = defineProps<{ revision: number }>()
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const start = new Date(today + 'T12:00:00Z')
start.setUTCDate(start.getUTCDate() - 29)
const from = ref(start.toISOString().slice(0, 10))
const to = ref(today)
const method = ref('ALL')
const data = ref<Report>()
const error = ref('')
const busy = ref(false)
const exporting = ref(false)
let applied = { from: from.value, to: to.value, method: 'ALL' }
let pending = false
const date = (value: string) => value.split('-').reverse().join('/')
const methodName = (value: string) => value === 'CASH' ? 'Efectivo' : value === 'CARD' ? 'Tarjeta' : 'Todos los métodos'
async function load() {
  if (busy.value) { pending = true; return }
  busy.value = true; error.value = ''
  try {
    data.value = await accountRequest<Report>('/reports/revenue?' + new URLSearchParams(applied))
  } catch (failure) {
    data.value = undefined
    error.value = failure instanceof Error ? failure.message : 'No se pudo consultar el reporte.'
  } finally {
    busy.value = false
    if (pending) { pending = false; void load() }
  }
}
function search() {
  const days = (Date.parse(to.value + 'T00:00:00Z') - Date.parse(from.value + 'T00:00:00Z')) / 86400000 + 1
  if (!Number.isFinite(days) || days < 1 || days > 366) {
    error.value = 'Selecciona un rango de 1 a 366 días, con desde anterior o igual a hasta.'
    return
  }
  applied = { from: from.value, to: to.value, method: method.value }
  return load()
}
onMounted(load)
async function exportCsv() {
  if (busy.value || exporting.value || !data.value) return
  exporting.value = true; error.value = ''
  // The response contains the effective dates, including server defaults.
  const filters = { from: data.value.from, to: data.value.to, method: data.value.method }
  try { await downloadCsv('/reports/revenue.csv?' + new URLSearchParams(filters), 'ingresos.csv') }
  catch (failure) { error.value = failure instanceof Error ? failure.message : 'No se pudo descargar el CSV.' }
  finally { exporting.value = false }
}
watch(() => props.revision, load)
</script>

<template>
  <section class="panel revenue-panel">
    <h2>Reporte de ingresos</h2>
    <p>Fechas de cobro en Ciudad de México. Incluye pagos registrados; excluye fondos de caja, cambio y estancias sin pago.</p>
    <form class="history-filters" @submit.prevent="search">
      <div><label for="revenue-from">Cobros desde</label><input id="revenue-from" v-model="from" type="date" min="0001-01-01" max="9998-12-31" required :disabled="busy"></div>
      <div><label for="revenue-to">Cobros hasta (inclusive)</label><input id="revenue-to" v-model="to" type="date" min="0001-01-01" max="9998-12-31" required :disabled="busy"></div>
      <div><label for="revenue-method">Método de pago</label><select id="revenue-method" v-model="method" :disabled="busy"><option value="ALL">Todos</option><option value="CASH">Efectivo</option><option value="CARD">Tarjeta</option></select></div>
      <button :disabled="busy">Consultar ingresos</button>
    </form>
    <p><button class="secondary" :disabled="busy || exporting || !data" @click="exportCsv">{{ exporting ? 'Descargando…' : 'Descargar ingresos CSV' }}</button> Exporta el desglose diario de la consulta aplicada.</p>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">Consultando ingresos…</p>
    <template v-if="data">
      <p class="revenue-range">{{ date(data.from) }} – {{ date(data.to) }} · {{ methodName(data.method) }} · {{ data.timeZone }}</p>
      <div class="summary">
        <div><span>Ingresos totales (MXN)</span><strong>{{ money(data.totals.total) }}</strong><span>{{ data.totals.paymentCount }} pagos</span></div>
        <div><span>Efectivo (MXN)</span><strong>{{ money(data.totals.cashTotal) }}</strong><span>{{ data.totals.cashCount }} pagos</span></div>
        <div><span>Tarjeta (MXN)</span><strong>{{ money(data.totals.cardTotal) }}</strong><span>{{ data.totals.cardCount }} pagos</span></div>
      </div>
      <p v-if="!data.days.length" role="status">No hay pagos registrados para estos filtros.</p>
      <div v-else class="table-wrap"><table>
        <thead><tr><th>Fecha de cobro</th><th>Pagos</th><th>Efectivo (MXN)</th><th>Tarjeta (MXN)</th><th>Total (MXN)</th></tr></thead>
        <tbody><tr v-for="day in data.days" :key="day.date"><td>{{ date(day.date) }}</td><td>{{ day.paymentCount }}</td><td>{{ money(day.cashTotal) }} ({{ day.cashCount }})</td><td>{{ money(day.cardTotal) }} ({{ day.cardCount }})</td><td>{{ money(day.total) }}</td></tr></tbody>
        <tfoot><tr><th>Total</th><td>{{ data.totals.paymentCount }}</td><td>{{ money(data.totals.cashTotal) }}</td><td>{{ money(data.totals.cardTotal) }}</td><td>{{ money(data.totals.total) }}</td></tr></tfoot>
      </table></div>
      <p class="muted">Solo se muestran días con pagos. Usa Consultar ingresos para incluir cobros recientes de otros cajeros.</p>
    </template>
    <button v-else-if="error" class="secondary" :disabled="busy" @click="load">Reintentar reporte</button>
  </section>
</template>
