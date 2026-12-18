import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const config = JSON.parse(await readFile(process.argv[2], 'utf8'))
for (const [name, service] of Object.entries(config.services)) {
  if (name !== 'proxy') assert.equal(service.ports?.length ?? 0, 0, `${name} must not publish ports`)
}
assert.equal(config.networks.data.internal, true)
assert.equal(config.networks.app.internal, true)
assert.equal(config.networks.restore.internal, true)
assert.equal(config.services.api.environment.SPRING_PROFILES_ACTIVE, 'production')
assert.equal(config.services.api.environment.SPRING_DATASOURCE_PASSWORD, undefined)
assert.equal(config.services.api.environment.PARKING_ADMIN_PASSWORD, undefined)
assert.equal(config.services.db.environment.POSTGRES_PASSWORD, undefined)
assert.ok(config.services.api.secrets.some(s => s.target === 'spring.datasource.password'))
assert.ok(config.services.api.secrets.some(s => s.target === 'PARKING_ADMIN_PASSWORD'))
assert.ok(config.services.api.secrets.every(s => s.source !== 'db_admin_password'))
assert.equal(config.services.api.read_only, true)
assert.deepEqual(config.services['restore-check'].networks, { restore: null })
assert.ok(!JSON.stringify(config).includes('local-parking'))
console.log('Production topology verified: only proxy publishes ports, isolated database/restore networks, file-based secrets, non-admin API credentials.')
