import { useState } from 'react';
import { ColorField, Segmented, Slider, Switch, Help } from './controls';
import {
  averageFields, cornerNames, dataFields, showWidget, widgetNames,
  type OverlayStyle, type Widget, type WidgetKind, type TrailShape } from './overlay';

export type Layer = WidgetKind | 'water' | 'paddle';
export type Settings = {
  line: number; lineVisible: boolean; smoothing: boolean; fill: boolean; frames: number; blade: number; style: OverlayStyle;
};

type Props = {
  conflicts: number; // 平滑與補缺口打架的幀數
  settings: Settings; selected: Layer;
  onChange: (patch: Partial<Settings>) => void;
  onSelect: (layer: Layer) => void;
  onLogo: (file: File | null) => void;
  onReset: () => void;
  canUndo: boolean; // 剛重設過，可以復原
  onRemember: () => void;
  onForget: () => void;
  hasPreferences: boolean; // 這個瀏覽器存過自己的預設值
  note: string;
};

const layers: readonly (readonly [Layer, string])[] = [
  ...(Object.entries(widgetNames) as [WidgetKind, string][]),
  ['water', '水平線'], ['paddle', '槳影與槳身'],
];

const isWidget = (layer: Layer): layer is WidgetKind => layer !== 'water' && layer !== 'paddle';

// 左邊選圖層，下面只出現那一層的設定
export function Inspector({ conflicts, settings, selected, onChange, onSelect, onLogo, onReset, canUndo, onRemember, onForget, hasPreferences, note }: Props) {
  const { style } = settings;
  const restyle = (patch: Partial<OverlayStyle>) => onChange({ style: { ...style, ...patch } });
  const update = (kind: WidgetKind, patch: Partial<Widget>) =>
    restyle({ widgets: { ...style.widgets, [kind]: { ...style.widgets[kind], ...patch } } });
  const shown = (layer: Layer) => layer === 'water' ? settings.lineVisible : isWidget(layer) && style.widgets[layer].on;
  const name = layers.find(([layer]) => layer === selected)![1];
  // 記住是哪一項開不起來；一切到別的項目就收掉警告
  const [full, setFull] = useState<Layer | null>(null);
  if (full && full !== selected) setFull(null);

  return (
    <>
      <details className="preferences">
        <summary>我的預設 <Help label="我的預設">把目前的小工具、顏色、水平線高度和 Logo 記在這個瀏覽器，下次直接套用。</Help></summary>
        <div className="preferences-actions">
          <button type="button" className="button button-outline" onClick={onRemember}>記住目前設定</button>
          <button type="button" className="button button-quiet" onClick={onReset}>
            {canUndo ? '復原剛才的重設' : hasPreferences ? '回到我的預設' : '全部恢復預設'}
          </button>
          {hasPreferences && <button type="button" className="button button-quiet" onClick={onForget}>忘記我的預設</button>}
        </div>
        <p className="hint" role="status">{note}</p>
      </details>
      <ul className="layers" aria-label="畫面上的項目">
        {layers.map(([layer, text]) => (
          <li key={layer} className={layer === selected ? 'is-selected' : undefined}>
            <button type="button" aria-pressed={layer === selected} onClick={() => onSelect(layer)}>
              <span>{text}</span>
              {isWidget(layer) && style.widgets[layer].on && <small>{cornerNames[style.widgets[layer].corner]}</small>}
            </button>
            {layer !== 'paddle' && <Switch aria-label={`顯示${text}`} checked={shown(layer)} onChange={event => {
              const on = event.currentTarget.checked;
              setFull(null);
              if (!isWidget(layer)) onChange({ lineVisible: on });
              else if (!on) update(layer, { on });
              else {
                const widgets = showWidget(style.widgets, layer);
                if (widgets) restyle({ widgets }); else setFull(layer);
              }
              onSelect(layer);
            }} />}
          </li>
        ))}
      </ul>
      {full === selected && <p className="error" role="alert">四個角落都有小工具了，先關掉一個。</p>}

      <section className="properties" aria-label={`${name}的設定`}>
        <h3>{name}{selected === 'water' && <> <Help label="水平線">也可以直接拖影片上的把手。入水、出水都用這條線判斷。</Help></>}
          {selected === 'stopwatch' && <> <Help label="碼錶">顯示影片時間，不用另外按開始。</Help></>}</h3>
        {isWidget(selected) && <WidgetSettings kind={selected} item={style.widgets[selected]} onLogo={onLogo}
          onChange={patch => update(selected, patch)} />}
        {selected === 'water' && (settings.lineVisible ? <>
          <Slider label="高度" value={Math.round(100 - settings.line)} min={0} max={100}
            text={`距底部 ${Math.round(100 - settings.line)}%`} onChange={height => onChange({ line: 100 - height })} />
          <ColorField label="線的顏色" value={style.waterline} onChange={waterline => restyle({ waterline })} />
        </> : <p className="hint">關閉時改用槳頭往返判斷拉槳與回槳。</p>)}
        {selected === 'paddle' && <>
          <div className="field">
            <label className="field-label" htmlFor="setting-trail-shape">槳影樣式</label>
            <select id="setting-trail-shape" value={style.trailShape}
              onChange={event => restyle({ trailShape: event.currentTarget.value as TrailShape })}>
              <option value="lines">整支槳線條</option>
              <option value="tip">槳尖軌跡</option>
              <option value="fan">扇形填滿</option>
              <option value="both">握把與槳尖兩條軌跡</option>
              <option value="comet">槳葉彗星尾</option>
            </select>
          </div>
          <div className="field">
            <span className="field-label">槳影範圍</span>
            <Segmented label="槳影範圍" value={style.trailMode} onChange={trailMode => restyle({ trailMode })}
              options={[['phase', '拉槳、回槳分開'], ['frames', '固定長度']]} />
          </div>
          {/* 分開模式固定從這次拉槳／回槳的起點累積，長度不適用 */}
          {style.trailMode === 'frames' && <Slider label="槳影持續時間" value={settings.frames} min={1} max={250}
            unit="幀" onChange={frames => onChange({ frames })} />}
          <label className="field-inline">隨時間淡化
            <Switch checked={style.trailFade} onChange={event => restyle({ trailFade: event.currentTarget.checked })} />
          </label>
          {style.trailShape !== 'both' && <ColorField label="槳影" value={style.trail} onChange={trail => restyle({ trail })} />}
          <ColorField label="握把端" value={style.handle} onChange={handle => restyle({ handle })} />
          <ColorField label="槳尖端" value={style.tip} onChange={tip => restyle({ tip })} />
          {style.trailShape === 'both' ? <label className="field-inline">顯示槳身
            <Switch checked={style.bothShaft} onChange={event => restyle({ bothShaft: event.currentTarget.checked })} />
          </label> : <Slider label="槳身不透明度" value={style.shaftOpacity} min={0} max={100} unit="%"
            onChange={shaftOpacity => restyle({ shaftOpacity })} />}
          {(style.trailShape === 'both' ? style.bothShaft : style.shaftOpacity > 0) && <>
            <ColorField label={settings.lineVisible ? '水面上的槳身' : '槳身'} value={style.above} onChange={above => restyle({ above })} />
            {settings.lineVisible && <ColorField label="入水部分" value={style.submerged} onChange={submerged => restyle({ submerged })} />}
          </>}
          <Slider label="槳葉延伸" value={settings.blade} min={0} max={99} unit="%"
            onChange={blade => onChange({ blade })} />
          <div className="field-inline">
            <span><label htmlFor="setting-smoothing">平滑軌跡</label> <Help label="平滑軌跡">減少抖動，適合慢動作。</Help></span>
            <Switch id="setting-smoothing" checked={settings.smoothing} onChange={event => onChange({ smoothing: event.currentTarget.checked })} />
          </div>
          <div className="field-inline">
            <span><label htmlFor="setting-fill">曲線補缺口</label> <Help label="曲線補缺口">模型漏抓的短缺口，用前後軌跡的曲線補上。</Help></span>
            <Switch id="setting-fill" checked={settings.fill} onChange={event => onChange({ fill: event.currentTarget.checked })} />
          </div>
          {conflicts > 0 && <p className="error" role="alert">
            兩者衝突：平滑把 {conflicts} 個補出來的點拉離缺口曲線超過槳長 10%。建議關掉其中一個再比對。
          </p>}
        </>}
      </section>
    </>
  );
}

function WidgetSettings({ kind, item, onChange, onLogo }: {
  kind: WidgetKind; item: Widget;
  onChange: (patch: Partial<Widget>) => void; onLogo: (file: File | null) => void;
}) {
  if (!item.on) return <p className="hint">打開開關後可以調整。</p>;
  const fields = kind === 'data' ? Object.keys(dataFields) : kind === 'average' ? averageFields : [];
  return (
    <>
      {kind === 'logo' && <label className="field">
        <span className="field-label">換成其他圖片（預設是運動科學與科技中心）</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => onLogo(event.currentTarget.files?.[0] ?? null)} />
      </label>}
      {fields.length > 0 && <fieldset className="field">
        <legend>顯示欄位</legend>
        <div className="chips">
          {fields.map(field => (
            <button key={field} type="button" aria-pressed={item.fields.includes(field)} onClick={() => onChange({
              // 依固定順序排列，和點選先後無關
              fields: fields.filter(name => name === field ? !item.fields.includes(name) : item.fields.includes(name)),
            })}>{dataFields[field]}</button>
          ))}
        </div>
      </fieldset>}
      <Slider label="大小" value={item.size} min={0.6} max={1.8} step={0.1} text={`${Math.round(item.size * 100)}%`}
        onChange={size => onChange({ size })} />
      {kind !== 'logo' && <ColorField label="文字顏色" value={item.color} onChange={color => onChange({ color })} />}
      <ColorField label="底色" value={item.background} onChange={background => onChange({ background })} />
      <Slider label="底色濃度" value={item.opacity} min={0} max={1} step={0.05} text={`${Math.round(item.opacity * 100)}%`}
        onChange={opacity => onChange({ opacity })} />
    </>
  );
}
