import { Users, Video, FileText, FolderKanban, Clapperboard, Download, Languages } from 'lucide-vue-next'

export function useEpisodePipelineDefinitions(refs: any) {
  const { t } = useI18n()
  const { sbs, assetTotalCount, assetReadyCount, shotVidCount } = refs

  const prodTabDefs = computed(() => [
    { id: 'assets', label: t('nav.assets'), icon: FolderKanban, badge: assetTotalCount.value ? `${assetReadyCount.value}/${assetTotalCount.value}` : '' },
    { id: 'storyboard', label: t('nav.storyboardSplit'), icon: Clapperboard, badge: sbs.value.length ? `${sbs.value.length}` : '' },
    { id: 'videos', label: t('nav.videoGeneration'), icon: Video, badge: shotVidCount.value ? `${shotVidCount.value}/${sbs.value.length}` : '' },
  ])
  const stepLabels = computed(() => [t('nav.raw'), t('nav.rewrite')])
  const mainStageDefs = computed(() => [
    { id: 'script', label: t('nav.script'), desc: t('nav.scriptDesc'), icon: FileText },
    { id: 'assets', label: t('nav.assets'), desc: t('nav.assetsDesc'), icon: FolderKanban },
    { id: 'storyboard', label: t('nav.storyboard'), desc: t('nav.storyboardDesc'), icon: Clapperboard },
    { id: 'videos', label: t('nav.videos'), desc: t('nav.videosDesc'), icon: Video },
    { id: 'overseas', label: t('nav.overseas'), desc: t('nav.overseasDesc'), icon: Languages },
    { id: 'export', label: t('nav.export'), desc: t('nav.exportDesc'), icon: Download },
  ])
  const sidebarSections = computed(() => [
    {
      id: 'script', label: t('nav.script'), items: [
        { key: 'script:raw', label: t('nav.raw'), desc: '', icon: FileText },
        { key: 'script:rewrite', label: t('nav.rewrite'), desc: '', icon: FileText },
      ],
    },
    {
      id: 'production', label: t('nav.production'), items: [
        { key: 'prod:assets', label: t('nav.assets'), desc: '', icon: Users },
        { key: 'prod:storyboard', label: t('nav.storyboardSplit'), desc: '', icon: Clapperboard },
        { key: 'prod:videos', label: t('nav.videoGeneration'), desc: '', icon: Video },
      ],
    },
    {
      id: 'overseas', label: t('nav.overseas'), items: [
        { key: 'overseas:desk', label: t('nav.overseasDesk'), desc: '', icon: Languages },
      ],
    },
    {
      id: 'export', label: t('nav.export'), items: [
        { key: 'export:merge', label: t('nav.mergeExport'), desc: '', icon: Download },
      ],
    },
  ])
  return { prodTabDefs, stepLabels, mainStageDefs, sidebarSections }
}
