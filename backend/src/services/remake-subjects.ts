/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 主体解析：只读取当前分镜关联且当前用户可见的角色、场景与道具。 */
import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { OverseasError } from './overseas-errors.js'
import type { TranslationScope } from './translate-crud.js'

export interface RemakeSubject {
  kind: 'character' | 'scene' | 'prop'
  id: number
  name: string
  image_path: string | null
  image_url: string | null
  local_path: string | null
}

function imagePath(localPath: string | null, imageUrl: string | null): string | null {
  const value = localPath || imageUrl
  return value ? value.replace(/^\/+/, '') : null
}

export async function getRemakeShotSubjects(scope: TranslationScope, storyboardId: number) {
  const [storyboard] = await db.select().from(schema.storyboards).where(and(
    eq(schema.storyboards.id, storyboardId),
    eq(schema.storyboards.episodeId, scope.episodeId),
    isNull(schema.storyboards.deletedAt),
  )).limit(1)
  if (!storyboard) throw new OverseasError('INVALID_REMAKE_CONFIG', '分镜不属于当前集', 404)

  const [characterLinks, propLinks] = await Promise.all([
    db.select().from(schema.storyboardCharacters).where(eq(schema.storyboardCharacters.storyboardId, storyboardId)),
    db.select().from(schema.storyboardProps).where(eq(schema.storyboardProps.storyboardId, storyboardId)),
  ])
  const [characterRows, propRows, sceneRows] = await Promise.all([
    db.select().from(schema.characters).where(and(
      inArray(schema.characters.id, characterLinks.length ? characterLinks.map((row) => row.characterId) : [-1]),
      isNull(schema.characters.deletedAt),
      or(eq(schema.characters.dramaId, scope.dramaId), eq(schema.characters.userId, scope.userId),
        and(isNull(schema.characters.userId), eq(schema.characters.origin, 'official'))),
    )),
    db.select().from(schema.props).where(and(
      inArray(schema.props.id, propLinks.length ? propLinks.map((row) => row.propId) : [-1]),
      isNull(schema.props.deletedAt),
      or(eq(schema.props.dramaId, scope.dramaId), eq(schema.props.userId, scope.userId),
        and(isNull(schema.props.userId), eq(schema.props.origin, 'official'))),
    )),
    storyboard.sceneId
      ? db.select().from(schema.scenes).where(and(
          eq(schema.scenes.id, storyboard.sceneId),
          isNull(schema.scenes.deletedAt),
          or(eq(schema.scenes.dramaId, scope.dramaId), eq(schema.scenes.userId, scope.userId),
            and(isNull(schema.scenes.userId), eq(schema.scenes.origin, 'official'))),
        ))
      : Promise.resolve([] as (typeof schema.scenes.$inferSelect)[]),
  ])

  const characterIds = new Set(characterLinks.map((row) => row.characterId))
  const propIds = new Set(propLinks.map((row) => row.propId))
  const subjects: RemakeSubject[] = []
  for (const scene of sceneRows) {
    subjects.push({ kind: 'scene', id: scene.id, name: scene.location, image_path: imagePath(scene.localPath, scene.imageUrl), image_url: scene.imageUrl, local_path: scene.localPath })
  }
  for (const character of characterRows.filter((row) => characterIds.has(row.id)).sort((a, b) => a.id - b.id)) {
    subjects.push({ kind: 'character', id: character.id, name: character.name, image_path: imagePath(character.localPath, character.imageUrl), image_url: character.imageUrl, local_path: character.localPath })
  }
  for (const prop of propRows.filter((row) => propIds.has(row.id)).sort((a, b) => a.id - b.id)) {
    subjects.push({ kind: 'prop', id: prop.id, name: prop.name, image_path: imagePath(prop.localPath, prop.imageUrl), image_url: prop.imageUrl, local_path: prop.localPath })
  }
  const referenceImages = [...new Set(subjects.map((subject) => subject.image_path).filter((value): value is string => !!value))].slice(0, 9)
  return { storyboard_id: storyboardId, subjects, reference_images: referenceImages }
}
