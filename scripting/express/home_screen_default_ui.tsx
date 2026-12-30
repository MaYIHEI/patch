// 把快递放在 Scripting 的首页 Tab 上: 直接挂包裹页, 不 present、不 exit
import { Navigation, useState } from 'scripting'
import { HomePage } from './components/HomePage'
import { IdPage } from './components/IdPage'
import { MinePage } from './components/MinePage'
import { measure } from './components/Sink'
import { seenVersion, useNewer } from './update'

// Scripting 自己有底栏, 再放三个 Tab 会叠成两层, 所以身份码和我的从右上角、左上角打开
function Sheet(props: { mine: boolean }) {
  const dismiss = Navigation.useDismiss(), [close] = useState(() => () => dismiss()), [newer, setNewer] = useNewer()
  return props.mine ? <MinePage onClose={close} active newer={newer} onNewer={setNewer} /> : <IdPage onClose={close} active />
}
const show = (mine: boolean) => { measure(); return Navigation.present({ element: <Sheet mine={mine} />, modalPresentationStyle: 'fullScreen' }) }

export default function HomeScreenView() {
  const [newer, setNewer] = useNewer()
  return <HomePage home={{ mine: () => { show(true).then(() => setNewer(seenVersion())) }, code: () => { show(false) }, newer: !!newer }} />
}
