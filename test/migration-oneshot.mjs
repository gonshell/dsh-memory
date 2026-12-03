/** #170 迁移一次性验证：difficulty 5→NULL 只执行一次（不重置使用信号学到的合法 5）。 */
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { openStore } from '../dist/index.mjs'
const path = '/tmp/dsh-mem-mig-' + Date.now() + '.db'
try {
  let s = openStore(path)
  const id = s.add({ text: '迁移一次性验证记忆内容', kind: 'semantic' })
  assert.equal(s.get(id).difficulty, null, '新记忆 difficulty=NULL')
  s.close()
  s = openStore(path)
  assert.equal(s.get(id).difficulty, null, '重开后仍 NULL（已迁移）')
  // 模拟使用信号学到 difficulty=5
  s.db.prepare('UPDATE memories SET difficulty = 5 WHERE id = ?').run(id)
  s.close()
  s = openStore(path)
  assert.equal(s.get(id).difficulty, 5, '#170: 合法 5 分不被再次迁移重置')
  s.close()
  console.log('#170 migration-oneshot: PASS')
} finally { try { rmSync(path, { force: true }); rmSync(path + '-wal', { force: true }); rmSync(path + '-shm', { force: true }) } catch {} }
