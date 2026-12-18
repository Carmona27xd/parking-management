<script setup lang="ts">
import { vehicleLabel } from './vehicle'
import { computed, onMounted, ref } from 'vue'
import { parkingRequest } from './api'
import { type Checkout, type Quote, money } from './cash'
const props = defineProps<{ stayId: number }>()
const emit = defineEmits<{ completed: [checkout: Checkout]; cancel: [] }>()
const quote = ref<Quote>()
const method = ref<'CASH' | 'CARD'>('CASH')
const received = ref<number>()
const busy = ref(false)
const error = ref('')
const change = computed(() => Math.round(((received.value ?? 0) - (quote.value?.amount ?? 0)) * 100) / 100)
async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true; error.value = ''
  try { await action() } catch (failure) { error.value = failure instanceof Error ? failure.message : 'No se pudo registrar el pago.' }
  finally { busy.value = false }
}
function refresh() { return run(async () => { quote.value = await parkingRequest(`/stays/${props.stayId}/quote`) }) }
function pay() {
  return run(async () => {
    const paid = await parkingRequest<Checkout>(`/stays/${props.stayId}/exit`, {
      method: method.value, received: method.value === 'CARD' ? quote.value!.amount : received.value,
      expectedAmount: quote.value!.amount,
    })
    emit('completed', paid)
  })
}
onMounted(refresh)
</script>

<template>
  <section class="panel checkout-panel">
    <h2>Cobrar y registrar salida</h2>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <template v-if="quote">
      <p><strong>{{ quote.plate }} {{ vehicleLabel(quote) }} · Total: {{ money(quote.amount) }} MXN</strong></p>
      <p>{{ quote.billedHours }} hora(s) iniciada(s) a {{ money(quote.hourlyRate) }} MXN. El importe se vuelve a verificar al confirmar.</p>
      <form @submit.prevent="pay">
        <label for="payment-method">Método de pago</label>
        <select id="payment-method" v-model="method" :disabled="busy"><option value="CASH">Efectivo</option><option value="CARD">Tarjeta</option></select>
        <template v-if="method === 'CASH'">
          <label for="received">Efectivo recibido (MXN)</label>
          <input id="received" v-model.number="received" type="number" :min="quote.amount" max="99999999999999.99" step="0.01" required :disabled="busy">
          <p>Cambio: {{ money(Math.max(0, change)) }} MXN</p>
        </template>
        <p v-else>Confirma el pago en tu terminal antes de registrarlo aquí.</p>
        <button :disabled="busy || (method === 'CASH' && (received === undefined || change < 0))">Confirmar pago y salida</button>
      </form>
    </template>
    <button class="secondary" :disabled="busy" @click="refresh">Actualizar importe</button>
    <button class="secondary" :disabled="busy" @click="emit('cancel')">Cancelar</button>
  </section>
</template>
