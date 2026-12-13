<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { parkingRequest } from './api'
import { type CashDashboard, type Shift, money, date } from './cash'
const props = defineProps<{ revision: number }>()
const emit = defineEmits<{ changed: [] }>()
const data = ref<CashDashboard>()
const openingCash = ref(0)
const countedCash = ref<number | undefined>()
const lastClosed = ref<Shift>()
const busy = ref(false)
const error = ref('')
async function refresh() { data.value = await parkingRequest('/cash') }
async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true; error.value = ''
  try { await action() } catch (failure) { error.value = failure instanceof Error ? failure.message : 'No se pudo consultar la caja.' }
  finally { busy.value = false }
}
function open() {
  return run(async () => {
    await parkingRequest('/cash/shifts', { openingCash: openingCash.value })
    lastClosed.value = undefined; countedCash.value = undefined
    await refresh(); emit('changed')
  })
}
function close() {
  return run(async () => {
    lastClosed.value = await parkingRequest<Shift>(`/cash/shifts/${data.value!.active!.id}/close`, { countedCash: countedCash.value })
    await refresh(); emit('changed')
  })
}
onMounted(() => run(refresh))
watch(() => props.revision, () => run(refresh))
</script>

<template>
  <section class="panel">
    <h2>Mi caja</h2>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <template v-if="data">
      <template v-if="data.active">
        <p>Turno #{{ data.active.id }} · {{ date(data.active.openedAt) }} · {{ data.active.username }}</p>
        <p>Fondo inicial: {{ money(data.active.openingCash) }} · Cobros: {{ data.active.paymentCount }}</p>
        <p>Efectivo: {{ money(data.active.cashTotal) }} · Tarjeta: {{ money(data.active.cardTotal) }}</p>
        <p><strong>Efectivo esperado: {{ money(data.active.expectedCash) }}</strong></p>
        <form @submit.prevent="close">
          <label for="counted-cash">Efectivo contado al cierre (MXN)</label>
          <input id="counted-cash" v-model.number="countedCash" type="number" min="0" max="99999999999999.99" step="0.01" required :disabled="busy">
          <button :disabled="busy">Cerrar turno</button>
        </form>
      </template>
      <form v-else @submit.prevent="open">
        <p>Abre un turno antes de registrar cobros. Las entradas pueden continuar sin caja abierta.</p>
        <label for="opening-cash">Fondo inicial en efectivo (MXN)</label>
        <input id="opening-cash" v-model.number="openingCash" type="number" min="0" max="99999999999999.99" step="0.01" required :disabled="busy">
        <button :disabled="busy">Abrir turno</button>
      </form>
      <p v-if="lastClosed" class="message notice" role="status">Turno #{{ lastClosed.id }} cerrado. Diferencia: {{ money(lastClosed.difference ?? 0) }} MXN.</p>
      <h3>Mis últimos cierres</h3>
      <p v-if="!data.recent.length" class="muted">Sin cierres registrados.</p>
      <div v-else class="table-wrap"><table>
        <thead><tr><th>Turno</th><th>Cierre</th><th>Efectivo</th><th>Tarjeta</th><th>Esperado</th><th>Contado</th><th>Diferencia</th></tr></thead>
        <tbody><tr v-for="shift in data.recent" :key="shift.id"><td>#{{ shift.id }}</td><td>{{ date(shift.closedAt!) }}</td><td>{{ money(shift.cashTotal) }}</td><td>{{ money(shift.cardTotal) }}</td><td>{{ money(shift.expectedCash) }}</td><td>{{ money(shift.countedCash ?? 0) }}</td><td>{{ money(shift.difference ?? 0) }}</td></tr></tbody>
      </table></div>
    </template>
    <button v-else :disabled="busy" @click="run(refresh)">{{ busy ? 'Cargando caja…' : 'Reintentar caja' }}</button>
  </section>
</template>
