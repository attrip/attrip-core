import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { optimizeAsset, checkTransferBudget } from './index.mjs'

test('a synthetic banner shrinks and never upscales', async () => {
  const source = await sharp({create:{width:640,height:320,channels:3,background:'#432'}}).png({compressionLevel:0}).toBuffer()
  for (const width of [240,1280]) {
    const result = await optimizeAsset(source,{type:'image',width})
    assert.match(result.filename,/^[a-f0-9]{24}\.webp$/)
    const meta = await sharp(result.bytes).metadata()
    assert.equal(meta.width, Math.min(width,640))
    assert.equal(meta.height, meta.width/2)
    assert.ok(checkTransferBudget(source.length,result.bytes.length).passed)
  }
})
test('small scripts stay intact and large scripts retain license notices', async () => {
  const script = b => optimizeAsset(Buffer.from(b),{type:'script'})
  assert.equal((await script('x=1')).changed,false)
  const output = await script('/*! License */\n'+' '.repeat(500)+'function add(a,b){return a+b}')
  assert.match(output.bytes.toString(),/License/)
  assert.equal(Function(output.bytes.toString()+';return add(1,2)')(),3)
})
test('a byte budget catches growth and rejects an empty baseline', () => {
  assert.equal(checkTransferBudget(100,20).passed,true)
  assert.equal(checkTransferBudget(100,101).passed,false)
  assert.throws(()=>checkTransferBudget(0,0))
})
