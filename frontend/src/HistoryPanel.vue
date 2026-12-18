<script setup lang="ts">
import { vehicleLabel, type VehicleDetails } from './vehicle'
import { computed, onMounted, ref, watch } from 'vue'
import { parkingRequest } from './api'
import { money } from './cash'
import { downloadCsv } from './downloadCsv'

interface HistoryRow extends VehicleDetails {
  id: number; plate: string; enteredAt: string; exitedAt: string | null; hourlyRate: number
  amount: number | null; enteredBy: string | null; exitedBy: string | null
  paymentMethod: string | null; hasReceipt: boolean
}
interface HistoryPage { items: HistoryRow[]; total: number; page: number; pageSize: number; totalPages: number }
const props = defineProps<{ revision: number }>()
const emit = defineEmits<{ receipt: [id: number] }>()
const plate = ref('')
const status = ref('ALL')
const from = ref('')
const to = ref('')
const pageSize = ref(20)
const data = ref<HistoryPage>()
const busy = ref(false)
const error = ref('')
const exporting = ref(false)
let applied = { plate: '', status: 'ALL', from: '', to: '', pageSize: 20 }
let pendingPage: number | undefined
const formatter = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Mexico_City' })
const date = (value: string) => formatter.format(new Date(value))
const first = computed(() => data.value?.total ? (data.value.page - 1) * data.value.pageSize + 1 : 0)
const last = computed(() => data.value ? first.value + data.value.items.length - (data.value.total ? 1 : 0) : 0)

async function load(page: number) {
  if (busy.value) { pendingPage = page; return }
  busy.value = true; error.value = ''
  try {
    const query = new URLSearchParams({ ...applied, page: String(page), pageSize: String(applied.pageSize) })
    data.value = await parkingRequest<HistoryPage>('/history?' + query.toString())
  } catch (failure) {
    data.value = undefined
    error.value = failure instanceof Error ? failure.message : 'No se pudo consultar el historial.'
  } finally {
    busy.value = false
    if (pendingPage !== undefined) {
      const next = pendingPage; pendingPage = undefined
      void load(next)
    }
  }
}
function search() {
  if (from.value && to.value && from.value > to.value) {
    error.value = 'La fecha desde no puede ser posterior a la fecha hasta.'
    return
  }
  applied = { plate: plate.value, status: status.value, from: from.value, to: to.value, pageSize: pageSize.value }
  return load(1)
}
function reset() {
  plate.value = ''; status.value = 'ALL'; from.value = ''; to.value = ''; pageSize.value = 20
  return search()
}
async function exportCsv() {
  if (exporting.value || busy.value || !data.value) return
  exporting.value = true; error.value = ''
  const { pageSize: ignored, ...filters } = applied
  try { await downloadCsv('/parking/history.csv?' + new URLSearchParams(filters), 'historial.csv') }
  catch (failure) { error.value = failure instanceof Error ? failure.message : 'No se pudo descargar el CSV.' }
  finally { exporting.value = false }
}
onMounted(() => load(1))
watch(() => props.revision, () => load(data.value?.page ?? 1))
</script>

<template>
  <section class="panel history-panel">
    <h2>Historial de estancias</h2>
    <p>Filtra por fecha de entrada. Fechas y horas en Ciudad de México; el día hasta se incluye completo.</p>
    <form class="history-filters" @submit.prevent="search">
      <div><label for="history-plate">Placa completa o parcial</label><input id="history-plate" v-model.trim="plate" maxlength="20" placeholder="ABC-123" :disabled="busy"></div>
      <div><label for="history-status">Estado</label><select id="history-status" v-model="status" :disabled="busy"><option value="ALL">Todas</option><option value="ACTIVE">Dentro</option><option value="EXITED">Finalizadas</option></select></div>
      <div><label for="history-from">Entrada desde</label><input id="history-from" v-model="from" type="date" min="0001-01-01" max="9998-12-31" :disabled="busy"></div>
      <div><label for="history-to">Entrada hasta</label><input id="history-to" v-model="to" type="date" min="0001-01-01" max="9998-12-31" :disabled="busy"></div>
      <div><label for="history-size">Por página</label><select id="history-size" v-model.number="pageSize" :disabled="busy"><option :value="10">10</option><option :value="20">20</option><option :value="50">50</option></select></div>
      <button :disabled="busy">Buscar historial</button>
      <button type="button" class="secondary" :disabled="busy" @click="reset">Limpiar filtros</button>
    </form>
    <p><button class="secondary" :disabled="busy || exporting || !data" @click="exportCsv">{{ exporting ? 'Descargando…' : 'Descargar historial CSV' }}</button> Todos los resultados de los filtros aplicados, en todas las páginas.</p>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">Consultando historial…</p>
    <template v-if="data">
      <p v-if="!data.total" role="status">No hay estancias que coincidan con los filtros.</p>
      <template v-else>
        <p role="status">Mostrando {{ first }}–{{ last }} de {{ data.total }} estancias.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Folio</th><th>Placa</th><th>Estado</th><th>Entrada</th><th>Salida</th><th>Tarifa</th><th>Importe</th><th>Pago</th><th>Responsables</th><th>Comprobante</th></tr></thead>
          <tbody><tr v-for="stay in data.items" :key="stay.id">
            <td>#{{ stay.id }}</td><td><strong class="plate">{{ stay.plate }}</strong><small class="vehicle-info">{{ vehicleLabel(stay) }}</small></td><td>{{ stay.exitedAt ? 'Finalizada' : 'Dentro' }}</td>
            <td>{{ date(stay.enteredAt) }}</td><td>{{ stay.exitedAt ? date(stay.exitedAt) : 'Pendiente' }}</td>
            <td>{{ money(stay.hourlyRate) }}</td><td>{{ stay.amount !== null ? money(stay.amount) : 'Pendiente' }}</td>
            <td>{{ stay.paymentMethod === 'CASH' ? 'Efectivo' : stay.paymentMethod === 'CARD' ? 'Tarjeta' : 'Sin pago registrado' }}</td>
            <td>Entrada: {{ stay.enteredBy ?? 'Sin registro' }}<br>Salida: {{ stay.exitedBy ?? 'Sin registro' }}</td>
            <td><button v-if="stay.hasReceipt" class="secondary" :disabled="busy" @click="emit('receipt', stay.id)">Ver comprobante</button><span v-else>Sin comprobante</span></td>
          </tr></tbody>
        </table></div>
        <nav class="history-pagination" aria-label="Paginación del historial">
          <button class="secondary" :disabled="busy || data.page <= 1" @click="load(data.page - 1)">Anterior</button>
          <span>Página {{ data.page }} de {{ data.totalPages }}</span>
          <button class="secondary" :disabled="busy || data.page >= data.totalPages" @click="load(data.page + 1)">Siguiente</button>
        </nav>
      </template>
    </template>
    <button v-else-if="error" class="secondary" :disabled="busy" @click="load(1)">Reintentar historial</button>
  </section>
</template>
