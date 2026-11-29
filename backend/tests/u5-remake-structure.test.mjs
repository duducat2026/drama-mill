/*
 * U5 简化重制结构锁定：生成隔离、逐镜编排、费用闸门、路径安全与乐观应用。
 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('视频生成链透传集与重制元数据，完成回写显式门禁', () => {
  const generate = read('src/services/generation-generate.ts')
  assert.match(generate, /episodeId\?: number/)
  assert.match(generate, /applyToStoryboard\?: boolean/)
  assert.match(generate, /u5Remake\?: Record<string, unknown>/)
  assert.ok(generate.includes('episodeId: params.episodeId'))
  assert.ok(generate.includes('applyToStoryboard: params.applyToStoryboard'))
  assert.ok(generate.includes('u5Remake: params.u5Remake'))
  assert.match(generate, /params\.noBalance = true/)
  const queue = read('src/services/generation-queue.ts')
  assert.match(queue, /episodeId\?: number/)
  const poll = read('src/services/generation-poll.ts')
  assert.ok(poll.includes('params.applyToStoryboard !== false'))
  const helpers = read('src/services/generation-helpers.ts')
  assert.ok(helpers.includes('if (record.episodeId) return record.episodeId'))
})

test('源视频与参考帧守门拒绝越界路径并用 realpath 防软链', () => {
  const paths = read('src/services/remake-paths.ts')
  assert.ok(paths.includes('static/${category}/${scope.userId}/${scope.dramaId}/'))
  assert.ok(paths.includes('u5-frames/${scope.episodeId}'))
  assert.match(paths, /segment !== '\.\.'/)
  assert.match(paths, /fs\.realpathSync/)
  assert.match(paths, /contained\(tenantRoot, candidate\)/)
  assert.match(paths, /value\.includes\('\\\\'\)/)
  const frame = read('src/services/remake-frame.ts')
  assert.match(frame, /runFfprobe/)
  assert.match(frame, /runFfmpeg/)
  assert.ok(frame.includes('Number(value.format?.duration) * 1000'))
  assert.match(frame, /fs\.rmSync\(output\.abs/)
})

test('配置只接受当前集分镜、可见风格与更早的上一镜参考', () => {
  const config = read('src/services/remake-config.ts')
  assert.ok(config.includes('remakeConfigJson: config'))
  assert.doesNotMatch(config, /remakeConfigJson: JSON\.stringify/)
  assert.match(config, /eq\(schema\.storyboards\.episodeId, scope\.episodeId\)/)
  assert.match(config, /eq\(schema\.stylePresets\.userId, scope\.userId\)/)
  assert.match(config, /source\.storyboardNumber >= storyboard\.storyboardNumber/)
  assert.match(config, /resolveRemakeFrame\(scope, shot\.frame_path\)/)
  const subjects = read('src/services/remake-subjects.ts')
  assert.match(subjects, /storyboardCharacters/)
  assert.match(subjects, /storyboardProps/)
  assert.match(subjects, /eq\(schema\.characters\.userId, scope\.userId\)/)
  assert.match(subjects, /eq\(schema\.props\.userId, scope\.userId\)/)
})

test('目标语对白缺行、stale 或 hash 不一致时失败关闭', () => {
  const prompt = read('src/services/remake-prompt.ts')
  assert.match(prompt, /TRANSLATION_INCOMPLETE/)
  assert.match(prompt, /TRANSLATION_STALE/)
  assert.match(prompt, /row\.sourceHash !== currentHash/)
  assert.match(prompt, /row\.status !== 'completed'/)
  assert.ok(prompt.indexOf('const frame = resolveRemakeFrame') < prompt.indexOf('const { subjects }'))
  assert.match(prompt, /seen\.size >= 9/)
})

test('费用由服务端按真实模型逐镜重估并强制确认快照', () => {
  const cost = read('src/services/remake-cost.ts')
  assert.match(cost, /estimateVideoBatch/)
  assert.match(cost, /input\.durations\.map/)
  assert.ok(cost.includes('input.confirmed !== true'))
  assert.ok(cost.includes('COST_CONFIRMATION_REQUIRED'))
  assert.ok(cost.includes('ESTIMATE_CHANGED'))
  assert.match(cost, /agentConfirmThreshold/)
  const start = read('src/services/remake-start.ts')
  assert.ok(start.includes('confirmRemakeCost(input, prepared.estimate)'))
  assert.ok(start.includes("type: 'remake'"))
  assert.ok(start.includes('withNonMediaTaskLock'))
  assert.ok(start.includes('configId, model, duration:'))
})

test('父 runner 严格逐镜等待，失败继续且子任务不自动应用', () => {
  const runner = read('src/services/remake-runner.ts')
  assert.ok(runner.includes('await waitForChild(scope, taskId, childTaskId, storyboardId)'))
  assert.ok(runner.includes('params.nextIndex++'))
  assert.ok(runner.includes('params.failures.push'))
  assert.ok(runner.includes("finishNonMediaTask(taskId, 'completed'"))
  assert.ok(runner.includes('referenceVideoUrls: []'))
  assert.ok(runner.includes('referenceAudioUrls: []'))
  assert.ok(runner.includes('generateAudio: false'))
  assert.ok(runner.includes('applyShotTags: false'))
  assert.ok(runner.includes('applyToStoryboard: false'))
  assert.ok(runner.includes('noBalance: true'))
  assert.ok(runner.includes('sourceVideoUrl: storyboard.videoUrl'))
  assert.ok(runner.includes('sourceVideoModel: storyboard.videoModel'))
  assert.ok(runner.includes('sourceDuration: storyboard.duration'))
  assert.ok(runner.includes('sourceUpdatedAt: storyboard.updatedAt'))
})

test('apply/restore 锁分镜并校验任务归属、完成态与期望视频', () => {
  const apply = read('src/services/remake-apply.ts')
  assert.match(apply, /db\.transaction/)
  assert.match(apply, /\.for\('update'\)/)
  assert.match(apply, /eq\(schema\.sysTask\.type, 'video'\)/)
  assert.ok(apply.includes("task.status !== 'completed'"))
  assert.ok(apply.includes('EXPECTED_VIDEO_CHANGED'))
  assert.ok(apply.includes('(storyboard.videoUrl ?? null) !== expected'))
  assert.ok(apply.includes('sourceVideoUrl'))
  assert.doesNotMatch(apply, /rmSync|unlinkSync|deleteFile/)
})

test('重制路由覆盖配置、抽帧、费用、任务、应用与恢复', () => {
  const route = read('src/routes/episodes-overseas-remake.ts')
  for (const path of [
    "put('/:id/overseas/config'", "post('/:id/overseas/frames'",
    "post('/:id/overseas/remake/estimate'", "post('/:id/overseas/remake/generate'",
    "get('/:id/overseas/remake/tasks'", "post('/:id/overseas/remake/tasks/:taskId/apply'",
    "post('/:id/overseas/remake/tasks/:taskId/restore'",
  ]) assert.ok(route.includes(path), path)
  const shell = read('src/routes/episodes-overseas.ts')
  assert.ok(shell.includes("app.route('/', episodesOverseasRemake)"))
  const tasks = read('src/services/remake-tasks.ts')
  assert.ok(tasks.includes('source_video_url'))
  assert.ok(tasks.includes('new_video_url'))
  assert.ok(tasks.includes('can_apply'))
  assert.ok(tasks.includes('can_restore'))
})
