<script setup lang="ts">
import { vehicleLabel } from './vehicle'
import { type Receipt, money, date } from './cash'
defineProps<{ receipt: Receipt }>()
const print = () => window.print()
</script>
<template>
  <section class="panel receipt-panel">
    <h2>Comprobante de pago #{{ receipt.id }}</h2>
    <p>Estacionamiento · Comprobante de operación</p>
    <p>Placa: <strong>{{ receipt.plate }}</strong> {{ vehicleLabel(receipt) }} · Estancia #{{ receipt.stayId }}</p>
    <p>Entrada: {{ date(receipt.enteredAt) }} · Salida: {{ date(receipt.paidAt) }}</p>
    <p>Tarifa por hora iniciada: {{ money(receipt.hourlyRate) }} MXN</p>
    <p>Atendió: {{ receipt.username }} · Turno #{{ receipt.shiftId }}</p>
    <p>Pago: {{ receipt.method === 'CASH' ? 'Efectivo' : 'Tarjeta' }}</p>
    <p><strong>Total: {{ money(receipt.amount) }} MXN</strong></p>
    <p>Recibido: {{ money(receipt.received) }} MXN · Cambio: {{ money(receipt.change) }} MXN</p>
    <button @click="print">Imprimir comprobante</button>
  </section>
</template>
