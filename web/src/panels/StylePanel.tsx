import { useStore } from '../store';
import { BG_PRESETS, DEFAULT_PAGE_STYLE, FONT_OPTIONS, PAGE_TEMPLATES, type PageStyle } from '../types';
import Icon from '../components/Icon';
import SaveButton from '../components/SaveButton';
import { setDarkPref } from '../Settings';

/** 当前样式是否与某模板一致（用于高亮） */
function styleMatches(s: PageStyle, t: PageStyle): boolean {
  return (
    s.background === t.background &&
    s.fontFamily === t.fontFamily &&
    s.fontSize === t.fontSize &&
    s.lineHeight === t.lineHeight &&
    s.paragraphSpacing === t.paragraphSpacing &&
    s.maxWidth === t.maxWidth &&
    s.imageRadius === t.imageRadius &&
    s.imageShadow === t.imageShadow &&
    s.textColor === t.textColor
  );
}

export function StylePanel() {
  const s = useStore((s) => s.db.pageStyle);
  const update = useStore((s) => s.updatePageStyle);
  const setPanel = useStore((s) => s.setRightPanel);

  const set = (p: Partial<PageStyle>) => update(p);

  return (
    <>
      <div className="rpanel-head">
        <Icon name="style" size={16} />
        <div className="rpanel-title">页面样式</div>
        <button className="icon-btn" onClick={() => setPanel('style')} title="收起">
          <Icon name="close" size={15} />
        </button>
      </div>
      <div className="rpanel-body">
        <div className="field">
          <div className="field-label">风格模板</div>
          <div className="tpl-row">
            {PAGE_TEMPLATES.map((t) => {
              const on = styleMatches(s, t.style);
              return (
                <button
                  key={t.id}
                  className={`tpl-card${on ? ' on' : ''}`}
                  title={`${t.name} · ${t.hint}`}
                  onClick={() => {
                    set({ ...t.style });
                    // 深色模式与「暗夜」模板合并：选暗夜=开深色，选其他模板=关深色
                    setDarkPref(t.id === 'night');
                  }}
                >
                  <span className="tpl-swatch" style={{ background: t.swatch }} />
                  <span className="tpl-name">{t.name}</span>
                  <span className="tpl-hint">{t.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="field">
          <div className="field-label">页面底色</div>
          <div className="swatches">
            {BG_PRESETS.map((b) => (
              <div
                key={b.value}
                className={`swatch${s.background === b.value ? ' on' : ''}`}
                style={{ background: b.value }}
                title={b.name}
                onClick={() => set({ background: b.value, textColor: b.value === '#2C2E31' ? '#E4E0D9' : '#3A3A38' })}
              />
            ))}
          </div>
        </div>

        <div className="field">
          <div className="field-label">正文字体</div>
          <select className="sel-input" value={s.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })}>
            {FONT_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
        </div>

        <div className="field">
          <div className="field-label">字号 <span className="val">{s.fontSize}px</span></div>
          <input type="range" min={13} max={22} step={0.5} value={s.fontSize} onChange={(e) => set({ fontSize: +e.target.value })} />
        </div>

        <div className="field">
          <div className="field-label">行距 <span className="val">{s.lineHeight.toFixed(2)}</span></div>
          <input type="range" min={1.3} max={2.6} step={0.05} value={s.lineHeight} onChange={(e) => set({ lineHeight: +e.target.value })} />
        </div>

        <div className="field">
          <div className="field-label">段落间距 <span className="val">{s.paragraphSpacing}px</span></div>
          <input type="range" min={0} max={36} step={1} value={s.paragraphSpacing} onChange={(e) => set({ paragraphSpacing: +e.target.value })} />
        </div>

        <div className="field">
          <div className="field-label">正文宽度 <span className="val">{s.maxWidth === 0 ? '自适应' : s.maxWidth + 'px'}</span></div>
          <div className="seg">
            {[
              { v: 680, l: '窄' },
              { v: 800, l: '标准' },
              { v: 980, l: '宽' },
              { v: 0, l: '铺满' },
            ].map((o) => (
              <button key={o.v} className={s.maxWidth === o.v ? 'on' : ''} onClick={() => set({ maxWidth: o.v })}>
                {o.l}
              </button>
            ))}
          </div>
        </div>

        <div className="divider" />

        <div className="field">
          <div className="field-label">图片圆角 <span className="val">{s.imageRadius}px</span></div>
          <input type="range" min={0} max={26} step={1} value={s.imageRadius} onChange={(e) => set({ imageRadius: +e.target.value })} />
        </div>

        <div className="field">
          <div className="field-label">图片阴影</div>
          <div className="seg">
            {['无', '轻', '中', '重'].map((l, i) => (
              <button key={l} className={s.imageShadow === i ? 'on' : ''} onClick={() => set({ imageShadow: i })}>
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="divider" />

        <div className="field">
          <div className="field-label">文字颜色</div>
          <div className="swatches">
            {['#3A3A38', '#4A4640', '#2F3E46', '#4C4A52', '#E4E0D9'].map((c) => (
              <div
                key={c}
                className={`swatch${s.textColor === c ? ' on' : ''}`}
                style={{ background: c }}
                onClick={() => set({ textColor: c })}
              />
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 7, marginTop: 18 }}>
          <SaveButton label="保存样式" style={{ flex: 1 }} />
          <button className="btn sm" style={{ flex: 1 }} onClick={() => { set({ ...DEFAULT_PAGE_STYLE }); setDarkPref(false); }}>
            恢复默认
          </button>
        </div>

        <div className="hint" style={{ marginTop: 14 }}>
          这是整本世界观统一的页面样式，正文 / 关系网 / 时间轴 三个页面实时共用，改一处即三处同步。
          <br />选择「暗夜 · 墨蓝护眼」模板会同时开启深色模式（界面配色跟随变暗）；选其他模板或「恢复默认」则回到浅色。
        </div>
      </div>
    </>
  );
}
