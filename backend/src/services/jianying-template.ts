/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/**
 * 剪映草稿基础模板。
 * 数据结构参考 pyJianYingDraft 0.3.1（Apache-2.0, Copyright 2024 Gary Guan），
 * 见 .qoder/spec/design/borrowing-sources.md B-009；此处按 TypeScript 重写，不复制 Python 实现。
 */
import { randomUUID } from 'node:crypto'

export type JianyingVersion = 5 | 6

const MATERIAL_KEYS = [
  'ai_translates', 'audio_balances', 'audio_effects', 'audio_fades', 'audio_track_indexes', 'audios',
  'beats', 'canvases', 'chromas', 'color_curves', 'digital_humans', 'drafts', 'effects', 'flowers',
  'green_screens', 'handwrites', 'hsl', 'images', 'log_color_wheels', 'loudnesses',
  'manual_deformations', 'masks', 'material_animations', 'material_colors', 'multi_language_refs',
  'placeholders', 'plugin_effects', 'primary_color_wheels', 'realtime_denoises', 'shapes',
  'smart_crops', 'smart_relights', 'sound_channel_mappings', 'speeds', 'stickers', 'tail_leaders',
  'text_templates', 'texts', 'time_marks', 'transitions', 'video_effects', 'video_trackings',
  'videos', 'vocal_beautifys', 'vocal_separations',
]

const CAPCUT_MATERIAL_KEYS = [
  'flowers', 'videos', 'tail_leaders', 'audios', 'images', 'texts', 'effects', 'stickers', 'canvases',
  'transitions', 'audio_effects', 'audio_fades', 'beats', 'material_animations', 'placeholders',
  'placeholder_infos', 'speeds', 'common_mask', 'chromas', 'text_templates', 'realtime_denoises',
  'audio_pannings', 'audio_pitch_shifts', 'video_trackings', 'hsl', 'drafts', 'color_curves',
  'hsl_curves', 'primary_color_wheels', 'log_color_wheels', 'video_effects', 'ai_text_effects',
  'ai_generate_holders', 'audio_balances', 'handwrites', 'manual_deformations', 'manual_beautys',
  'plugin_effects', 'sound_channel_mappings', 'green_screens', 'shapes', 'material_colors',
  'digital_humans', 'digital_human_model_dressing', 'smart_crops', 'ai_translates',
  'audio_track_indexes', 'loudnesses', 'vocal_beautifys', 'vocal_separations', 'smart_relights',
  'time_marks', 'multi_language_refs', 'video_shadows', 'video_strokes', 'video_radius',
]

const PC_COMMON_ATTACHMENT = {
  ai_packaging_infos: [],
  ai_packaging_report_info: { caption_id_list: [], commercial_material: '', material_source: '', method: '', page_from: '', style: '', task_id: '', text_style: '', tos_id: '', video_category: '' },
  broll: { ai_packaging_infos: [], ai_packaging_report_info: { caption_id_list: [], commercial_material: '', material_source: '', method: '', page_from: '', style: '', task_id: '', text_style: '', tos_id: '', video_category: '' } },
  commercial_music_category_ids: [], pc_feature_flag: 0, recognize_tasks: [],
  reference_lines_config: { horizontal_lines: [], is_lock: false, is_visible: false, vertical_lines: [] },
  safe_area_type: 0, template_item_infos: [], unlock_template_ids: [],
}

const PC_TIMELINE_ATTACHMENT = {
  reference_lines_config: { horizontal_lines: [], is_lock: false, is_visible: false, vertical_lines: [] },
  safe_area_type: 0,
}

const PC_EDITING_ATTACHMENT = {
  editing_draft: {
    ai_remove_filter_words: { enter_source: '', right_id: '' }, ai_shorts_info: { report_params: '', type: 0 },
    cover_extra_info: { draft_id: '', position: 0, select_segment_id: '', select_segment_source_start: 0, select_segment_target_start: 0, slot_image_path: '', slot_info_config: { slot_image_path: '', used_video_algorithm_configs: [] }, type: 1, video_draft_source: -1 },
    crop_info_extra: { crop_mirror_type: 0, crop_rotate: 0, crop_rotate_total: 0 },
    cutsame_to_image_edit_template_id: '', digital_human_template_to_video_info: { has_upload_material: false, template_type: 0 },
    draft_used_recommend_function: '', edit_type: 0, eye_correct_enabled_multi_face_time: 0,
    has_adjusted_render_layer: false,
    image_ai_chat_info: { before_chat_edit: false, draft_modify_time: 0, generate_type: '', inspiration_item_id: '', inspiration_item_name: '', keyword_content: '', keyword_id: '', keyword_name: '', keyword_type: '', message_id: '', model_name: '', need_restore: false, picture_id: '', prompt_content: '', prompt_from: '', skill_ids: '', sugs_info: [] },
    image_ai_template_info: { first_draw_type: '', inspiration_id: '', item_type: '', request_id: '' },
    is_open_expand_player: false, is_template_text_ai_generate: false, is_use_adjust: false,
    is_use_ai_expand: false, is_use_ai_image: false, is_use_ai_remove: false, is_use_ai_video: false,
    is_use_audio_separation: false, is_use_chroma_key: false, is_use_curve_speed: false,
    is_use_digital_human: false, is_use_edit_multi_camera: false, is_use_lip_sync: false,
    is_use_lock_object: false, is_use_loudness_unify: false, is_use_noise_reduction: false,
    is_use_one_click_beauty: false, is_use_one_click_ultra_hd: false, is_use_retouch_face: false,
    is_use_smart_adjust_color: false, is_use_smart_body_beautify: false, is_use_smart_motion: false,
    is_use_subtitle_recognition: false, is_use_text_to_audio: false,
    material_edit_session: { material_edit_info: [], session_id: '', session_time: 0 },
    paste_segment_list: [], profile_entrance_type: '', publish_enter_from: '', publish_type: '',
    single_function_type: 0, text_convert_case_types: [], version: '1.0.0',
    video_recording_create_draft: '',
    video_to_image_edit: { edit_template_id: '', image: { draft_id: '', expected_version: '', generation_id: '', height: 0, index: 0, model_id: '', model_name: '', origin_path: '', path: '', picture_id: '', skill_id: '', status: 0, width: 0 }, message_id: '', output_type: 0, source_duration: 0, source_vid: '' },
    video_to_image_info: { create_time: 0, enter_from: '', error_code: 0, finish_time: 0, images: [], log_id: '', message_id: '', origin_request_finish_time: 0, origin_request_id: '', output_type: 0, request_id: '', source_cover_path: '', source_duration: 0, source_local_identifier: '', source_vid: '', source_video_path: '', status: 0, title: '', topic_id: '' },
  },
}

export const JIANYING_TRANSITIONS = {
  dissolve: { name: '叠化', effectId: '6724845717472416269', resourceId: '322577', overlap: true },
  fade_black: { name: '闪黑', effectId: '6724239388189921806', resourceId: '321493', overlap: false },
  fade_white: { name: '闪白', effectId: '6724845376098013708', resourceId: '322575', overlap: false },
  wipe_left: { name: '向左', effectId: '6724227717195108867', resourceId: '359529', overlap: false },
  wipe_right: { name: '向右', effectId: '6724227599616184836', resourceId: '359527', overlap: false },
} as const

export function emptyMaterialStore(version: JianyingVersion = 5): Record<string, any[]> {
  return Object.fromEntries((version === 6 ? CAPCUT_MATERIAL_KEYS : MATERIAL_KEYS).map(key => [key, []]))
}

export function isCapCutDraftRoot(draftRoot: string): boolean {
  return /(^|[\\/])CapCut([\\/]|$)/i.test(draftRoot)
}

function draftPlatform(version: JianyingVersion, draftRoot: string) {
  const capcut = version === 6 && isCapCutDraftRoot(draftRoot)
  return {
    os: /^[A-Za-z]:[\\/]/.test(draftRoot) ? 'windows' : 'mac', os_version: '',
    app_id: capcut ? 359289 : 3704, app_version: capcut ? '9.9.0' : version === 5 ? '5.9.0' : '6.0.0',
    app_source: capcut ? 'cc' : 'lv', device_id: '', hard_disk_id: '', mac_address: '',
  }
}

export function draftFileName(version: JianyingVersion): string {
  return version === 5 ? 'draft_content.json' : 'draft_info.json'
}

export function createJianyingBase(input: {
  version: JianyingVersion
  name: string
  width: number
  height: number
  durationUs: number
  draftRoot: string
}): Record<string, any> {
  const capcut = input.version === 6 && isCapCutDraftRoot(input.draftRoot)
  const platform = draftPlatform(input.version, input.draftRoot)
  const now = Math.floor(Date.now() / 1000)
  return {
    canvas_config: { ...(input.version === 6 ? { background: null } : {}), height: input.height, ratio: 'original', width: input.width },
    color_space: 0,
    config: {
      adjust_max_index: 1, attachment_info: [], combination_max_index: 1, export_range: null,
      extract_audio_last_index: 1, lyrics_recognition_id: '', lyrics_sync: true, lyrics_taskinfo: [],
      maintrack_adsorb: true, material_save_mode: 0, multi_language_current: 'none',
      multi_language_list: [], multi_language_main: 'none', multi_language_mode: 'none',
      original_sound_last_index: 1, record_audio_last_index: 1, sticker_max_index: 1,
      subtitle_keywords_config: null, subtitle_recognition_id: '', subtitle_sync: true,
      subtitle_taskinfo: [], system_font_list: [], video_mute: false, zoom_info_params: null,
      ...(input.version === 6 ? { hdr_vivid: false, use_float_render: false, voice_change_sync: false } : {}),
    },
    cover: null,
    create_time: now,
    duration: input.durationUs,
    extra_info: null,
    fps: 30,
    free_render_index_mode_on: false,
    group_container: null,
    id: randomUUID().toUpperCase(),
    keyframe_graph_list: [],
    keyframes: { adjusts: [], audios: [], effects: [], filters: [], handwrites: [], stickers: [], texts: [], videos: [] },
    last_modified_platform: { ...platform },
    platform: { ...platform },
    materials: emptyMaterialStore(input.version),
    mutable_config: null,
    name: input.name,
    new_version: capcut ? '195.0.0' : input.version === 5 ? '110.0.0' : '120.0.0',
    relationships: [],
    render_index_track_mode_on: capcut,
    retouch_cover: null,
    source: 'default',
    static_cover_image_path: '',
    time_marks: null,
    tracks: [],
    update_time: now,
    version: 360000,
    ...(input.version === 6 ? {
      draft_type: 'video', function_assistant_info: {
        ai_caption: false, ai_caption_template_id: '', auto_adjust: false, auto_adjust_fixed: false,
        auto_adjust_fixed_value: 50, auto_adjust_segid_list: [], auto_caption: false, caption_opt: false,
        caption_opt_segid_list: [], color_correction: false, color_correction_fixed: false,
        color_correction_fixed_value: 50, color_correction_segid_list: [], deflicker_segid_list: [],
        enhance_quality: false, enhance_quality_segid_list: [], enhande_voice: false,
        enhance_voice_segid_list: [], audio_noise_segid_list: [], eye_correction: false,
        fixed_rec_applied: false, fps: { den: 1, num: 0 }, normalize_loudness: false,
        normalize_loudness_audio_denoise_segid_list: [], normalize_loudness_fixed: false,
        normalize_loudness_fixed_value: 50, retouch: false, retouch_segid_list: [],
        smart_rec_applied: false, smart_segid_list: [], smooth_slow_motion: false,
        video_noise_segid_list: [],
      },
      is_drop_frame_timecode: false, lyrics_effects: [], mixed_track_mode_on: false, path: '',
      smart_ads_info: { draft_url: '', page_from: '', routine: '' },
      uneven_animation_template_info: { composition: '', content: '', order: '', sub_template_info_list: [] },
    } : {}),
  }
}

export function createJianyingMeta(name: string, draftRoot: string, durationUs: number, version: JianyingVersion = 5): Record<string, any> {
  const nowUs = Date.now() * 1000
  return {
    cloud_package_completed_time: '', draft_cloud_capcut_purchase_info: '',
    draft_cloud_last_action_download: false, draft_cloud_materials: [], draft_cloud_purchase_info: '',
    draft_cloud_template_id: '', draft_cloud_tutorial_info: '', draft_cloud_videocut_purchase_info: '',
    draft_cover: version === 6 ? 'draft_cover.jpg' : '', draft_deeplink_url: '',
    draft_enterprise_info: { draft_enterprise_extra: '', draft_enterprise_id: '', draft_enterprise_name: '', enterprise_material: [] },
    draft_fold_path: `${draftRoot}/${name}`,
    draft_id: randomUUID().toUpperCase(),
    draft_is_ai_packaging_used: false, draft_is_ai_shorts: false, draft_is_ai_translate: false,
    draft_is_article_video_draft: false, draft_is_from_deeplink: 'false', draft_is_invisible: false,
    draft_materials: [0, 1, 2, 3, 6, 7, 8].map(type => ({ type, value: [] })),
    draft_materials_copied_info: [], draft_name: name, draft_new_version: '',
    draft_removable_storage_device: '', draft_root_path: draftRoot, draft_segment_extra_info: [],
    draft_type: '', tm_draft_cloud_completed: '', tm_draft_cloud_modified: 0,
    tm_draft_removed: 0, tm_duration: durationUs,
    ...(version === 6 ? {
      draft_has_unfinished_aigc_video_effect: false, draft_is_ae_produce: false,
      draft_is_cloud_temp_draft: false, draft_is_infinite_canvas_draft: false,
      draft_is_pippit_draft: false, draft_is_web_article_video: false,
      draft_need_rename_folder: false, draft_timeline_materials_size_: 0,
      draft_web_article_video_enter_from: '', pippit_avatar_url: '', pippit_extra_info: '',
      pippit_id: '', pippit_user_name: '', tm_draft_cloud_entry_id: -1,
      tm_draft_cloud_parent_entry_id: -1, tm_draft_cloud_space_id: -1, tm_draft_cloud_user_id: -1,
      tm_draft_create: nowUs, tm_draft_modified: nowUs,
    } : {}),
  }
}

export function createJianyingCompanions(json: Record<string, any>, draftName: string): { name: string; content: string }[] {
  const timelineId = String(json.id)
  const nowUs = Date.now() * 1000
  const serialized = JSON.stringify(json, null, 2)
  const segments = json.tracks.flatMap((track: any) => track.segments || [])
  const idMapping = {
    id_mapping: {
      mapping: segments.map((segment: any, index: number) => ({ short_id: String(1000 + index), uuid: segment.id })),
      next_index: 1000 + segments.length, version: '1.0.0',
    },
  }
  const project = {
    config: { color_space: json.color_space, hdr_vivid: false, mixed_track_mode_on: false, render_index_track_mode_on: false, use_float_render: false },
    create_time: nowUs, id: timelineId, main_timeline_id: timelineId,
    timelines: [{ create_time: nowUs, id: timelineId, is_marked_delete: false, name: '时间线01', update_time: nowUs }],
    update_time: nowUs, version: 0,
  }
  const encode = (value: unknown) => JSON.stringify(value, null, 2)
  return [
    { name: 'Timelines/project.json', content: encode(project) },
    { name: `Timelines/${timelineId}/draft_info.json`, content: serialized },
    { name: `Timelines/${timelineId}/attachment_editing.json`, content: encode(PC_EDITING_ATTACHMENT) },
    { name: `Timelines/${timelineId}/attachment_pc_common.json`, content: encode(PC_COMMON_ATTACHMENT) },
    { name: `Timelines/${timelineId}/common_attachment/attachment_id_mapping.json`, content: encode(idMapping) },
    { name: `Timelines/${timelineId}/common_attachment/attachment_pc_timeline.json`, content: encode(PC_TIMELINE_ATTACHMENT) },
    { name: `Timelines/${timelineId}/common_attachment/attachment_action_scene.json`, content: encode({ action_scene: { removed_segments: [], segment_infos: [] } }) },
    { name: `Timelines/${timelineId}/common_attachment/attachment_gen_ai_info.json`, content: encode({ gen_ai: { ai_func_config: { ai_common_configs: [], ai_effect_configs: [], ai_func_list: [], aigc_generation_configs: [] }, cc_agent_info: { agent_stringent_section_id_list: [], agent_stringent_used_tool_list: [], click_cnt: 0, consume_credits_function_list: [], conversation_ids: [], generate_success_cnt: 0, is_agent_stringent_used: false, is_agent_used: false, local_section_id_list: [], real_skill_list: [], request_cnt: 0, request_from: [], tool_list: [], user_select_skill_list: [] }, id: '', scene: '', version: '1.0.0' } }) },
    { name: `Timelines/${timelineId}/common_attachment/attachment_script_video.json`, content: encode({ script_video: { attachment_valid: false, language: '', overdub_recover: [], overdub_sentence_ids: [], parts: [], sync_subtitle: false, translate_segments: [], translate_type: '', version: '1.0.0' } }) },
    { name: 'attachment_pc_common.json', content: encode(PC_COMMON_ATTACHMENT) },
    { name: 'common_attachment/attachment_id_mapping.json', content: encode(idMapping) },
    { name: 'common_attachment/attachment_pc_timeline.json', content: encode(PC_TIMELINE_ATTACHMENT) },
    { name: 'draft_agency_config.json', content: encode({ is_auto_agency_enabled: false, is_auto_agency_popup: false, is_single_agency_mode: false, marterials: null, use_converter: false, video_resolution: 720 }) },
    { name: 'draft_biz_config.json', content: '' },
    { name: 'draft_settings', content: `[General]\ndraft_create_time=${Math.floor(nowUs / 1000)}\ndraft_last_edit_time=${Math.floor(nowUs / 1000)}\nreal_edit_keys=1\nreal_edit_seconds=0\n` },
    { name: 'performance_opt_info.json', content: encode({ manual_cancle_precombine_segs: null, need_auto_precombine_segs: null }) },
    { name: 'timeline_layout.json', content: encode({ dockItems: [{ dockIndex: 0, ratio: 1, timelineIds: [timelineId], timelineNames: ['时间线01'] }], layoutOrientation: 1 }) },
  ]
}
