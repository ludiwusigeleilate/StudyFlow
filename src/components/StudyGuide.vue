<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const emit = defineEmits(['complete', 'close', 'try'])
const dialog = ref(null)
const step = ref(0)
const titles = ['欢迎来到学习手帐', '亲手记下一件小事', '给计划挪个位置', '体验一次专注', '试着和学习助手说话']
const title = ref('')
const minutes = ref(25)
const task = ref(null)
const date = ref('今天')
const moved = ref('')
const running = ref(false)
const started = ref(false)
const paused = ref(false)
const seconds = ref(0)
const selectedPrompt = ref('')
const prompts = ['/规划 明天有 2 小时，帮我安排英语单词和数学错题复习', '/规划 我这周要复习 3 章高数，每天能学 1 小时，先给我一个草案']
const ready = computed(() => step.value === 0 || (step.value === 1 && task.value) || (step.value === 2 && moved.value) || (step.value === 3 && paused.value) || (step.value === 4 && selectedPrompt.value))
let timer
let previousFocus

function createTask() {
  const duration = Number(minutes.value)
  if (!title.value.trim() || !Number.isFinite(duration) || duration < 1 || duration > 240) return
  task.value = { title: title.value.trim(), minutes: duration }
}
function startTimer() {
  if (running.value) return
  started.value = true
  running.value = true
  timer = setInterval(() => { seconds.value += 1 }, 1000)
}
function pauseTimer() {
  clearInterval(timer)
  running.value = false
  paused.value = true
}
async function next() {
  if (!ready.value) return
  if (step.value === 4) { emit('complete', selectedPrompt.value); return }
  if (step.value === 3) { clearInterval(timer); running.value = false }
  step.value += 1
  await nextTick()
  dialog.value?.querySelector('h2')?.focus()
}
function keydown(event) {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); emit('close'); return }
  if (event.key !== 'Tab') return
  const controls = [...dialog.value.querySelectorAll('button:not(:disabled), input, select, [tabindex="0"]')].filter(el => el.getClientRects().length)
  const first = controls[0]
  const last = controls.at(-1)
  if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement))) { event.preventDefault(); last?.focus() }
  else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement))) { event.preventDefault(); first?.focus() }
}
onMounted(() => { previousFocus = document.activeElement; dialog.value?.focus() })
onBeforeUnmount(() => { clearInterval(timer); if (previousFocus?.isConnected) previousFocus.focus() })
</script>

<template>
  <div class="study-guide-overlay" @keydown="keydown">
    <section ref="dialog" class="study-guide" role="dialog" aria-modal="true" aria-labelledby="study-guide-title" aria-describedby="study-guide-description" tabindex="-1">
      <header>
        <span class="guide-label">入门手帐 · {{ step + 1 }} / {{ titles.length }}</span>
        <button class="guide-close" type="button" aria-label="关闭入门引导" @click="emit('close')">×</button>
      </header>
      <div class="guide-progress" aria-hidden="true"><span v-for="(_, index) in titles" :key="index" :class="{ active: index <= step }"></span></div>
      <h2 id="study-guide-title" tabindex="-1">{{ titles[step] }}</h2>
      <p id="study-guide-description" class="guide-note">这里是练习页。示例任务、计时和对话不会写入你的学习记录，也不会调用 AI。</p>
      <details class="guide-reference"><summary>更多功能与需求示例</summary><p><strong>连接学习助手：</strong>点击首页「连接考研智能体」，填写你使用的模型服务和 API Key。未连接模型时，仍可手动管理任务、日历和专注。</p><p>聊天框左下角「＋」可选择能力、填入示例和添加课表截图。你也可以直接说需求，不必记住指令。</p><p><strong>调整任务：</strong>/改期 把明天的数学任务移到后天，先给我预览。确认前不会修改；确认后可以撤销，已发生的专注记录会保留。</p><p><strong>课表：</strong>/课表 周一和周三 08:00–09:40 有课，请避开。截图需要支持图片的模型；周次或具体时刻不清楚时，助手会询问。</p><p><strong>分段学习：</strong>在「学习计划 → 新建或编辑任务 → 分段学习安排」添加多个日期和时段。同一任务只计一项，总时长自动合计。</p><p><strong>暂停与恢复：</strong>编辑任务的「任务状态」可暂停或跳过，腾出规划时间；恢复为待完成时会检查冲突。暂停、跳过不算完成。</p><p><strong>偏好：</strong>/偏好 预留10%缓冲，请先预览。长期偏好不会擅自移动已有安排。</p><p><strong>联网规划：</strong>连接模型后可为新计划检索公开备考资料并显示来源；搜索与模型可能计费。日常任务、日历和专注支持本地使用，账号与同步需要连接学习服务器。</p></details>

      <div class="guide-page">
        <template v-if="step === 0">
          <div class="guide-leaf" aria-hidden="true">❧</div>
          <p>从一件小事开始，把学习慢慢放进生活里。</p>
          <p>接下来，你会亲手创建任务、调整日期、开始并暂停专注，再选一句话练习向助手提问。</p>
          <p class="guide-tip">约 2 分钟。随时可以关闭，在设置中重新打开。</p>
        </template>

        <template v-else-if="step === 1">
          <p>想一件今天能完成的小事，为它写下名称和预计时长。</p>
          <form @submit.prevent="createTask">
            <label>任务名称<input v-model="title" maxlength="80" placeholder="例如：复习 20 个英语单词" required :disabled="!!task" /></label>
            <label>预计时长（分钟）<input v-model="minutes" type="number" min="1" max="240" required :disabled="!!task" /></label>
            <div class="guide-actions" v-if="!task">
              <button type="button" @click="title = '复习 20 个英语单词'; minutes = 25">填入示例</button>
              <button type="submit" class="guide-primary">创建练习任务</button>
            </div>
          </form>
          <p v-if="task" class="guide-result" role="status">✓ 已创建「{{ task.title }}」· {{ task.minutes }} 分钟 · 今天</p>
          <p class="guide-tip">正式使用时，在「学习计划」中创建任务，明确内容和时长会更容易开始。</p>
        </template>

        <template v-else-if="step === 2">
          <p>计划可以调整。把刚才的任务移到另一天试试。</p>
          <div class="guide-task"><strong>{{ task.title }}</strong><span>{{ task.minutes }} 分钟</span></div>
          <label>安排到<select v-model="date" aria-label="安排到"><option>今天</option><option>明天</option><option>后天</option></select></label>
          <button type="button" :disabled="date === '今天'" @click="moved = date">确认调整日期</button>
          <p v-if="moved" class="guide-result" role="status">调整前：今天 → 调整后：{{ moved }}</p>
          <p class="guide-tip">正式使用时，可在学习计划中调整日期；遇到变化，先调整再继续。</p>
        </template>

        <template v-else-if="step === 3">
          <p>准备开始「{{ task.title }}」。点击开始，再亲手暂停一次。</p>
          <div class="guide-timer" aria-label="练习计时">{{ String(Math.floor(seconds / 60)).padStart(2, '0') }}:{{ String(seconds % 60).padStart(2, '0') }}</div>
          <div class="guide-actions">
            <button class="guide-primary" type="button" :disabled="running" @click="startTimer">{{ started ? '继续练习计时' : '开始练习计时' }}</button>
            <button type="button" :disabled="!running" @click="pauseTimer">暂停练习计时</button>
          </div>
          <p v-if="paused" class="guide-result" role="status">✓ 你已经体验了开始和暂停。练习计时不会计入专注统计。</p>
          <p class="guide-tip">正式专注时，在「专注计时」选择任务；完成后再记录真实学习成果。</p>
        </template>

        <template v-else>
          <p>在学习助手中，输入 <strong>/规划</strong>，再说清可用时间和学习目标。先选择一个例子：</p>
          <div class="guide-examples"><button v-for="prompt in prompts" :key="prompt" type="button" :aria-pressed="selectedPrompt === prompt" :class="{ selected: selectedPrompt === prompt }" @click="selectedPrompt = prompt">{{ prompt }}</button></div>
          <div v-if="selectedPrompt" class="guide-result" role="status"><strong>已选好提问内容</strong><p>{{ selectedPrompt }}</p><p>实际使用时，助手会先生成草案，你确认后再安排任务。</p></div>
          <p class="guide-tip">此处只练习选择，不会发送消息。完成后可以到学习助手继续。</p>
        </template>
      </div>
      <footer>
        <button type="button" @click="emit('close')">稍后继续</button>
        <button class="guide-primary" type="button" :disabled="!ready" @click="next">{{ step === 0 ? '开始动手体验' : step === 4 ? '完成引导' : '下一步' }}</button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.study-guide-overlay{position:fixed;inset:0;z-index:2000;display:grid;place-items:center;padding:24px;background:rgba(29,39,31,.5);backdrop-filter:blur(5px)}
.study-guide{width:min(620px,100%);max-height:calc(100dvh - 48px);overflow:auto;padding:28px 32px;color:var(--ink,#344537);background:var(--surface,#fffdf6);border:1px solid var(--line,#d8dfcd);border-radius:20px;box-shadow:0 24px 90px #172c2530;font-style:normal;outline:none}
header,footer,.guide-actions,.guide-task{display:flex;align-items:center;justify-content:space-between;gap:12px}header{margin-bottom:16px}.guide-label{font-size:12px;letter-spacing:1px;color:var(--muted,#657668)}
.study-guide button{border:1px solid var(--line,#cdd6c6);background:var(--surface-soft,#f1f4e9);color:var(--ink,#344537);border-radius:10px;padding:10px 15px;line-height:1.5;font-style:normal}.study-guide button:focus-visible,.study-guide input:focus-visible,.study-guide select:focus-visible{outline:3px solid var(--blue,#709078);outline-offset:3px}.study-guide button:disabled{opacity:.45;cursor:not-allowed}.study-guide .guide-close{font-size:24px;padding:0 9px;background:transparent}.study-guide .guide-primary{background:var(--blue,#597860);color:var(--on-primary,#fff);border-color:transparent}
.guide-progress{display:flex;gap:7px}.guide-progress span{height:4px;flex:1;border-radius:4px;background:var(--line,#d9dfcf)}.guide-progress .active{background:var(--blue,#709078)}h2{margin:23px 0 12px;font-size:25px;line-height:1.4;font-weight:650;outline:none}.guide-note{font-size:12px;color:var(--muted,#657668);line-height:1.8;border-left:3px solid var(--line,#d8dfcd);padding-left:12px}.guide-page{min-height:270px;padding:10px 0 18px;line-height:1.85;font-size:14px}.guide-page p{margin:12px 0}.guide-tip{font-size:12px;color:var(--muted,#657668)}.guide-leaf{font-size:48px;color:var(--blue,#709078);line-height:1;text-align:center;margin:15px}.guide-page label{display:block;margin:15px 0;font-size:13px;font-weight:600}.guide-page input,.guide-page select{display:block;width:100%;padding:11px 12px;margin-top:6px;border:1px solid var(--line,#d8dfcd);border-radius:9px;background:var(--surface,#fffdf6);color:var(--ink,#344537)}.guide-actions{justify-content:flex-start;flex-wrap:wrap}.guide-result{padding:12px 15px;border:1px solid var(--line,#d8dfcd);border-radius:12px;background:var(--wash,#e9efdf);font-size:13px}.guide-task{padding:14px;background:var(--surface-soft,#f1f4e9);border-radius:10px}.guide-task span{white-space:nowrap;font-size:12px;color:var(--muted,#657668)}.guide-timer{text-align:center;font-variant-numeric:tabular-nums;font-size:48px;letter-spacing:3px;padding:20px 0;color:var(--blue,#597860)}.guide-examples{display:grid;gap:10px}.guide-examples button{text-align:left;font-size:13px}.guide-examples .selected{border-color:var(--blue,#597860);background:var(--wash,#e9efdf);box-shadow:inset 3px 0 var(--blue,#597860)}footer{border-top:1px solid var(--line,#d8dfcd);padding-top:18px}
@media(max-width:520px){.study-guide-overlay{padding:12px}.study-guide{padding:20px;max-height:calc(100dvh - 24px);border-radius:15px}h2{font-size:22px}.guide-page{min-height:250px}.guide-task{align-items:flex-start;flex-direction:column;gap:3px}}
</style>
