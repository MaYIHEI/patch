// 自己加取件码: 从剪贴板、截图、照片里认, 或者粘贴短信. 识别在手机上完成
import { changed } from '../feed'
import { importImages } from '../ocr'
import { handleAnyData } from '../utils'

async function add(work: () => Promise<number>) {
  let n = 0
  try { n = await work() } catch (e) { return void Dialog.alert({ title: '没有识别成功', message: (e as Error).message }) }
  await changed()
  if (n) HapticFeedback.notificationSuccess()
  Dialog.alert(n ? { title: `加好了 ${n} 个取件码`, message: '在包裹页的待取里。' } : { title: '没有新的取件码', message: '没认出取件码，或者这条已经有了。' })
}
export const ADDERS: [title: string, icon: string, run: () => Promise<void>][] = [
  ['从剪贴板认取件码', 'doc.on.clipboard', async () => {
    const image = await Pasteboard.getImage(), text = image ? '' : await Pasteboard.getString()
    if (!image && !text?.trim()) return void Dialog.alert({ title: '剪贴板是空的', message: '先复制取件短信或截图。' })
    await add(() => image ? importImages([image]) : handleAnyData(text!.trim()))
  }],
  ['从截图认取件码', 'photo', async () => {
    const images = await Photos.pickPhotos(9)
    if (images?.length) await add(() => importImages(images))
  }],
  ['拍取件通知', 'camera', async () => {
    const image = await Photos.takePhoto()
    if (image) await add(() => importImages([image]))
  }],
  ['输入短信', 'square.and.pencil', async () => {
    const text = await Dialog.prompt({ title: '添加短信', message: '粘贴一条取件短信', placeholder: '例如：菜鸟驿站提醒您，取件码 1234', cancelLabel: '取消', confirmLabel: '添加' })
    if (text?.trim()) await add(() => handleAnyData(text.trim()))
  }],
]
