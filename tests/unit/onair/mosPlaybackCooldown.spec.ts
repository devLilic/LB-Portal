import {describe,expect,it} from 'vitest'
import {createMosPlaybackCooldown,MOS_PLAYBACK_COOLDOWN_MS} from '../../../src/features/onair/mosPlaybackCooldown'

describe('MOS playback cooldown',()=>{
 it('accepts the first command and ignores repeats until one second has passed',()=>{
  const start=createMosPlaybackCooldown()
  expect(MOS_PLAYBACK_COOLDOWN_MS).toBe(1000)
  expect(start('story/item',100)).toBe(true)
  expect(start('story/item',101)).toBe(false)
  expect(start('story/item',1099)).toBe(false)
  expect(start('story/item',1100)).toBe(true)
  expect(start('story/item',1101)).toBe(false)
 })
 it('keeps different MOS identities independent',()=>{
  const start=createMosPlaybackCooldown()
  expect(start('story-a/item',0)).toBe(true)
  expect(start('story-b/item',10)).toBe(true)
  expect(start('story-a/item',20)).toBe(false)
  expect(start('story-b/item',1010)).toBe(true)
 })
})
