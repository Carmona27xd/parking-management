<script setup lang="ts">
import { ref, watch } from 'vue'
import { accountRequest } from './admin'

const props = defineProps<{ capacity: number; hourlyRate: number }>()
const emit = defineEmits<{ saved: [] }>()
const capacity = ref(props.capacity)
const hourlyRate = ref(props.hourlyRate)
const busy = ref(false)
const error = ref('')
const notice = ref('')
watch(() => [props.capacity, props.hourlyRate], () => {
  capacity.value = props.capacity
  hourlyRate.value = props.hourlyRate
})

async function save() {
  if (busy.value) return
  error.value = ''; notice.value = ''
  if (!Number.isInteger(capacity.value) || capacity.value <= 0 || capacity.value > 2147483647
      || !Number.isFinite(hourlyRate.value) || hourlyRate.value < 0.01 || hourlyRate.value > 99999999.99
      || Math.abs(hourlyRate.value * 100 - Math.round(hourlyRate.value * 100)) > 0.000001) {
    error.value = 'Ingresa una capacidad entera positiva y una tarifa válida con máximo dos decimales.'
    return
  }
  busy.value = true
  try {
    await accountRequest('/admin/config', { capacity: capacity.value, hourlyRate: hourlyRate.value })
    notice.value = 'Configuración guardada.'
    emit('saved')
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : 'No se pudo guardar la configuración.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="panel">
    <h2>Configuración del estacionamiento</h2>
    <p>La tarifa se aplica a las nuevas entradas. Los vehículos dentro conservan la tarifa de su ingreso.</p>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <p v-if="notice" class="message notice" role="status">{{ notice }}</p>
    <form @submit.prevent="save">
      <label for="capacity">Capacidad total</label>
      <input id="capacity" v-model.number="capacity" type="number" min="1" max="2147483647" step="1" required :disabled="busy">
      <label for="hourly-rate">Tarifa por hora iniciada (MXN)</label>
      <input id="hourly-rate" v-model.number="hourlyRate" type="number" min="0.01" max="99999999.99" step="0.01" required :disabled="busy">
      <button :disabled="busy">{{ busy ? 'Guardando…' : 'Guardar configuración' }}</button>
    </form>
  </section>
</template>
