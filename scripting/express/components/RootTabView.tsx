import { Navigation, Tab, TabView, useObservable, useState } from 'scripting'
import { HomePage } from './HomePage'
import { IdPage } from './IdPage'
import { MinePage } from './MinePage'
import { useNewer } from '../update'

export function RootTabView(props: { tab?: string; item?: string }) {
  const tab = useObservable(props.tab ?? 'parcels'), dismiss = Navigation.useDismiss(), [close] = useState(() => () => dismiss()), now = tab.value, [newer, setNewer] = useNewer()
  return (
    <TabView selection={tab as any} tint="systemBlue" tabViewStyle="sidebarAdaptable" tabBarMinimizeBehavior="onScrollDown">
      <Tab title="包裹" systemImage="shippingbox.fill" value="parcels"><HomePage onClose={close} first={props.item} /></Tab>
      <Tab title="身份码" systemImage="barcode" value="code"><IdPage onClose={close} active={now === 'code'} /></Tab>
      <Tab title="我的" systemImage={newer ? 'person.crop.circle.badge.fill' : 'person.crop.circle.fill'} value="mine"><MinePage onClose={close} active={now === 'mine'} newer={newer} onNewer={setNewer} /></Tab>
    </TabView>
  )
}
