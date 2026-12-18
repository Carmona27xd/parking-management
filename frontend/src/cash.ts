import type { VehicleDetails } from './vehicle'
export interface Quote extends VehicleDetails {
  stayId: number; plate: string; enteredAt: string; quotedAt: string
  hourlyRate: number; billedHours: number; amount: number
}
export interface Receipt extends VehicleDetails {
  id: number; stayId: number; shiftId: number; username: string; plate: string
  enteredAt: string; paidAt: string; hourlyRate: number
  method: 'CASH' | 'CARD'; amount: number; received: number; change: number
}
export interface Checkout { stay: { id: number; plate: string; amount: number }; receipt: Receipt }
export interface Shift {
  id: number; username: string; openedAt: string; openingCash: number; closedAt: string | null
  countedCash: number | null; paymentCount: number; cashTotal: number; cardTotal: number
  expectedCash: number; difference: number | null
}
export interface CashDashboard { active: Shift | null; recent: Shift[] }
export const money = (amount: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(amount)
export const date = (value: string) => new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
