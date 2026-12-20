/**
 * v0.16.13 TDD（bug #216）：T65 抽取文本完整性校验；T66 抽取输入不含 tool-call 参数/工具输出。
 */
import assert from 'node:assert/strict'

process.env.DSH_HOME = '/tmp/dsh-extract-216-home'
const M = await import('../dist/index.mjs')

const mem = (text, extra = {}) => ({ text, kind: 'semantic', value: 1, reason: 'r', ...extra })
const validate = (text) => M.validateExtraction({ memories: [mem(text)] })

// ── T65：完整性校验（第 5 条）──────────────────────────────────────────────
{
  // #34 原始碎片：以 ） 开头 + 括号不配对 + 无句末标点
  assert.deepEqual(validate('选择）后重写 TECH 再开发'), [], 'T65: #34 半句碎片被丢弃')
  for (const bad of [
    ') 以闭括号开头但结尾完整的句子。',
    '这是一个括号没有配对的句子（缺少右括号。',
    '这是一个比较长的句子但结尾是的',
    '这是一个比较长的句子但结尾是和',
    '这是一个比较长的句子但结尾是等',
    '这是一条没有句末标点的完整内容',
    '这是一个比较长的句子但结尾是（',
  ]) {
    assert.deepEqual(validate(bad), [], `T65: 不完整文本被丢弃：${bad}`)
    assert.equal(M.isCompleteMemoryText(bad), false, `T65: isCompleteMemoryText false：${bad}`)
  }
  // 合法：括号配对 + 完整句尾
  const good = '确认（A、B、C 选择）后重写 TECH 再开发。'
  const ok = M.validateExtraction({ memories: [mem(good, { value: 0.9 })] })
  assert.equal(ok?.length, 1, 'T65: 合法完整句保留')
  assert.equal(ok?.[0]?.text, good, 'T65: 合法文本原样保留')
  assert.equal(M.isCompleteMemoryText(good), true, 'T65: isCompleteMemoryText true')
  // 第 5 条失败只丢该项，不整批失败
  const mixed = M.validateExtraction({ memories: [mem('选择）后重写 TECH 再开发'), mem(good)] })
  assert.equal(mixed?.length, 1, 'T65: 无效项丢弃、合法项保留（不整批失败）')
  assert.equal(mixed?.[0]?.text, good, 'T65: 保留的是合法项')
  // 其余结构性校验仍整批失败（既有契约）
  assert.equal(M.validateExtraction({ memories: [{ text: '太短', kind: 'semantic', value: 0.5, reason: 'r' }] }), null, 'T65: 其余结构校验保持 null')
  // 所有项都不完整 → 返回 []（不是 null），LLM 合法空结果
  assert.deepEqual(M.validateExtraction({ memories: [mem('选择）后重写 TECH 再开发')] }), [], 'T65: 全部不完整 → []')
}

// ── T66：抽取输入边界（tool-call 参数/工具输出不进输入）──────────────────────
{
  const listeners = {}
  const ctx = { on: (name, fn) => { listeners[name] = fn; return () => {} } }
  const got = []
  M.registerCapture(ctx, (turn) => { got.push(turn) }, () => {})
  const events = [
    { type: 'user/message', seq: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '确认（A、B、C 选择）后重写 TECH 再开发。' }] } },
    {
      type: 'assistant/message', seq: 2,
      data: {
        message: {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'REASONING_ONLY_MARKER 想一想' },
            { type: 'text', text: '先写规格，随后执行命令。' },
            { type: 'tool-call', id: 'c1', name: 'bash', arguments: '{"command":"cat > spec <<EOF\\nTOOL_ARGS_ONLY_MARKER 选择）后重写 TECH 再开发\\nEOF"}' },
          ],
        },
      },
    },
    { type: 'tool/result', seq: 3, data: { source: { kind: 'tool' }, content: [{ type: 'text', text: 'TOOL_RESULT_ONLY_MARKER 工具输出正文' }] } },
    { type: 'turn/end', seq: 4, data: { reason: { kind: 'completed' }, turn: 1 } },
  ]
  const session = { id: 's216', header: { cwd: '/tmp' }, snapshotEvents: () => events }
  listeners['session/event'](session, events[3])
  await new Promise((r) => setImmediate(r))
  await new Promise((r) => setImmediate(r))
  assert.equal(got.length, 1, 'T66: 捕获一轮')
  const turn = got[0]
  assert.ok(turn.human.includes('确认（A、B、C 选择）后重写 TECH 再开发。'), 'T66: 用户 text 进入输入')
  assert.ok(turn.assistant.includes('先写规格，随后执行命令。'), 'T66: assistant text block 进入输入')
  assert.ok(!turn.assistant.includes('TOOL_ARGS_ONLY_MARKER'), 'T66: assistant tool-call 参数不进输入')
  assert.ok(!turn.assistant.includes('TOOL_RESULT_ONLY_MARKER'), 'T66: tool/result 输出不进输入')
  assert.ok(!turn.assistant.includes('REASONING_ONLY_MARKER'), 'T66: reasoning block 不进输入')
  const input = M.buildExtractInput(turn.human, turn.assistant)
  assert.ok(!input.includes('TOOL_ARGS_ONLY_MARKER') && !input.includes('TOOL_RESULT_ONLY_MARKER'), 'T66: LLM 输入不含工具参数/输出')
  assert.ok(input.includes('先写规格，随后执行命令。'), 'T66: LLM 输入含 assistant 纯文本')

  // 端到端 LLM 提取：输入不含工具文本；无效碎片被丢、合法项入库候选
  let seenInput = ''
  const caller = {
    route: { provider: 'fake', model: 'fake' },
    json: async (req, validateFn) => {
      seenInput = req.input
      return validateFn({ memories: [
        { text: '选择）后重写 TECH 再开发', kind: 'semantic', value: 1, reason: 'r' },
        { text: '确认（A、B、C 选择）后重写 TECH 再开发。', kind: 'semantic', value: 0.9, reason: '决策' },
      ] })
    },
  }
  const out = await M.extractTurnMemories(turn, { mode: 'llm', caller, threshold: 0.3 })
  assert.equal(out.source, 'llm', 'T66: LLM 成功路径')
  assert.equal(out.candidates.length, 1, 'T66: 只保留完整记忆（丢弃 #34 碎片）')
  assert.equal(out.candidates[0].text, '确认（A、B、C 选择）后重写 TECH 再开发。', 'T66: 合法项成候选')
  assert.ok(!seenInput.includes('TOOL_ARGS_ONLY_MARKER') && !seenInput.includes('TOOL_RESULT_ONLY_MARKER'), 'T66: 实际 LLM 输入不含工具参数/输出')
}

console.log('extract-216: PASS（T65 完整性校验 / T66 工具参数与输出不进输入）')
