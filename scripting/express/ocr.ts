// 从截图或照片里认取件码. 识别在手机上完成, 图片不上传也不保存
import { importAnyDataToStore } from './dataStore'

export async function importImages(images: UIImage[]): Promise<number> {
  let n = 0
  for (const image of images) {
    const { text } = await Vision.recognizeText(image, { recognitionLevel: 'accurate', recognitionLanguages: ['zh-Hans', 'en'], usesLanguageCorrection: false })
    if (text.trim()) n += await importAnyDataToStore(text)
  }
  return n
}
