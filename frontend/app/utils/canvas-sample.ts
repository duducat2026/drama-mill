import type { CanvasGraph } from '~/types/canvas'

/** 示例画板文案由调用方注入（i18n），工具本身保持纯函数便于结构测试 */
export interface CanvasSampleTexts {
  guideLabel: string
  promptLabel: string
  imageLabel: string
  roleLabel: string
  modelLabel: string
  comboLabel: string
  videoLabel: string
  fusionLabel: string
  framesLabel: string
  guide: string
  imagePrompt: string
  roleText: string
  comboPrompt: string
  videoPrompt: string
  fusionPrompt: string
  framesPrompt: string
}

export function sampleTexts(t: (key: string) => string): CanvasSampleTexts {
  return {
    guideLabel: t('canvas.sampleGuideLabel'),
    promptLabel: t('canvas.samplePromptLabel'),
    imageLabel: t('canvas.sampleImageLabel'),
    roleLabel: t('canvas.sampleRoleLabel'),
    modelLabel: t('canvas.sampleModelLabel'),
    comboLabel: t('canvas.sampleComboLabel'),
    videoLabel: t('canvas.sampleVideoLabel'),
    fusionLabel: t('canvas.sampleFusionLabel'),
    framesLabel: t('canvas.sampleFramesLabel'),
    guide: t('canvas.sampleGuide'),
    imagePrompt: t('canvas.sampleImagePrompt'),
    roleText: t('canvas.sampleRoleText'),
    comboPrompt: t('canvas.sampleComboPrompt'),
    videoPrompt: t('canvas.sampleVideoPrompt'),
    fusionPrompt: t('canvas.sampleFusionPrompt'),
    framesPrompt: t('canvas.sampleFramesPrompt'),
  }
}

/** 官方教程画布：对齐官方「产品图→种草视频」搭建示例并扩展视频参考能力——产品图 / 角色设定→模特图 / 双参考→种草合成图 / 3 秒种草视频 / 多图融合视频 / 首尾帧视频；
 * 生成节点内置官方示例产物（example_url）展示完整结果，模板仅在首次初始化时播种，之后用户编辑自己的副本 */
export function sampleCanvasGraph(texts: CanvasSampleTexts): CanvasGraph {
  return {
    schema_version: 1,
    nodes: [
      {
        id: 'sample-guide', type: 'text', label: texts.guideLabel, x: 40, y: 40, width: 360, height: 560,
        text: texts.guide,
      },
      {
        id: 'sample-image-prompt', type: 'text', label: texts.promptLabel, x: 460, y: 40, width: 300, height: 220,
        text: texts.imagePrompt,
      },
      {
        id: 'sample-image', type: 'image', label: texts.imageLabel, x: 820, y: 40, width: 320, height: 300,
        prompt: '', model: '', params: { size: '1280x720', reference_images: [], example_url: '/tutorial/official-product.jpg' },
      },
      {
        id: 'sample-role', type: 'text', label: texts.roleLabel, x: 460, y: 320, width: 300, height: 240,
        text: texts.roleText,
      },
      {
        id: 'sample-model', type: 'image', label: texts.modelLabel, x: 820, y: 380, width: 300, height: 320,
        prompt: '', model: '', params: { size: '720x960', reference_images: [], example_url: '/tutorial/official-model.jpg' },
      },
      {
        id: 'sample-combo-prompt', type: 'text', label: texts.promptLabel, x: 460, y: 620, width: 300, height: 220,
        text: texts.comboPrompt,
      },
      {
        id: 'sample-combo', type: 'image', label: texts.comboLabel, x: 820, y: 740, width: 300, height: 320,
        prompt: '', model: '', params: { size: '720x960', reference_images: [], example_url: '/tutorial/official-combo.jpg' },
      },
      {
        id: 'sample-video-prompt', type: 'text', label: texts.promptLabel, x: 1240, y: 40, width: 300, height: 220,
        text: texts.videoPrompt,
      },
      {
        id: 'sample-video', type: 'video', label: texts.videoLabel, x: 1240, y: 300, width: 340, height: 300,
        prompt: '', model: '',
        params: {
          duration: 3, aspect_ratio: '16:9', resolution: '720p', generate_audio: true,
          reference_image_urls: [], reference_video_urls: [], reference_audio_urls: [],
          example_url: '/tutorial/official-video.mp4',
          example_poster: '/tutorial/official-combo.jpg',
        },
      },
      {
        id: 'sample-fusion-prompt', type: 'text', label: texts.promptLabel, x: 1240, y: 660, width: 300, height: 220,
        text: texts.fusionPrompt,
      },
      {
        id: 'sample-fusion', type: 'video', label: texts.fusionLabel, x: 1240, y: 920, width: 340, height: 300,
        prompt: '', model: '',
        params: {
          duration: 3, aspect_ratio: '16:9', resolution: '720p', generate_audio: true,
          reference_image_urls: [], reference_video_urls: [], reference_audio_urls: [],
          example_url: '/tutorial/official-video-fusion.mp4',
          example_poster: '/tutorial/official-fusion-poster.jpg',
          example_reference_urls: ['/tutorial/official-compass.jpg', '/tutorial/official-climber.jpg', '/tutorial/official-peak.jpg'],
        },
      },
      {
        id: 'sample-frames-prompt', type: 'text', label: texts.promptLabel, x: 1640, y: 40, width: 300, height: 220,
        text: texts.framesPrompt,
      },
      {
        id: 'sample-frames', type: 'video', label: texts.framesLabel, x: 1640, y: 300, width: 340, height: 300,
        prompt: '', model: '',
        params: {
          duration: 3, aspect_ratio: '16:9', resolution: '720p', generate_audio: true,
          reference_image_urls: [], reference_video_urls: [], reference_audio_urls: [],
          example_url: '/tutorial/official-video-frames.mp4',
          example_poster: '/tutorial/official-stand.jpg',
          example_first_frame_url: '/tutorial/official-stand.jpg',
          example_last_frame_url: '/tutorial/official-sit.jpg',
        },
      },
    ],
    edges: [
      { id: 'sample-edge-image', source_node_id: 'sample-image-prompt', source_port: 'text', target_node_id: 'sample-image', target_port: 'prompt' },
      { id: 'sample-edge-model', source_node_id: 'sample-role', source_port: 'text', target_node_id: 'sample-model', target_port: 'prompt' },
      { id: 'sample-edge-combo', source_node_id: 'sample-combo-prompt', source_port: 'text', target_node_id: 'sample-combo', target_port: 'prompt' },
      { id: 'sample-edge-video', source_node_id: 'sample-video-prompt', source_port: 'text', target_node_id: 'sample-video', target_port: 'prompt' },
      { id: 'sample-edge-fusion', source_node_id: 'sample-fusion-prompt', source_port: 'text', target_node_id: 'sample-fusion', target_port: 'prompt' },
      { id: 'sample-edge-frames', source_node_id: 'sample-frames-prompt', source_port: 'text', target_node_id: 'sample-frames', target_port: 'prompt' },
    ],
    viewport: { x: 40, y: 30, zoom: 0.7 },
  }
}