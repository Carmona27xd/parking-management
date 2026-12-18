export interface VehicleDetails {
  brand: string | null
  model: string | null
  color: string | null
}

export function vehicleLabel(vehicle: VehicleDetails) {
  return [vehicle.brand, vehicle.model, vehicle.color].filter(Boolean).join(' · ')
}
