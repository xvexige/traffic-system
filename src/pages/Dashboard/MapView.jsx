/**
 * MapView — ECharts + 高德地图（echarts-extension-amap）
 *
 * 参考 case03 的 coordinateSystem: 'bmap' 方案：
 * 图表系列使用 coordinateSystem: 'amap'，直接绑定到 AMap 的坐标投影，
 * 不需要任何手动 viewport 同步——点位天然随地图固定，缩放/平移无漂移。
 */
import { useRef, useState, useCallback, useEffect } from 'react';
import * as echarts from 'echarts';
import 'echarts-extension-amap';
import { SENSORS, EDGES, SENSOR_MAP, MAP_CENTER } from '../../data/sensorData';

const GAODE_API_KEY       = 'e27e8a687b0fca316a074c6518ab4aa6';
const GAODE_SECURITY_CODE = '3c5dd518bfbbbfbdd04b1aef35b32d26';

// echarts-extension-amap 在 setOption 时会同步访问 window.AMap，
// 必须先加载好 AMap 脚本再调用 chart.setOption。
let _amapPromise = null;
function ensureAMap() {
  if (_amapPromise) return _amapPromise;
  _amapPromise = new Promise((resolve, reject) => {
    if (window.AMap) { resolve(); return; }
    window._AMapSecurityConfig = { securityJsCode: GAODE_SECURITY_CODE };
    const s = document.createElement('script');
    s.src     = `https://webapi.amap.com/maps?v=2.0&key=${GAODE_API_KEY}`;
    s.onload  = () => resolve();
    s.onerror = () => reject(new Error('AMap 加载失败'));
    document.head.appendChild(s);
  });
  return _amapPromise;
}

// 传感器全览包围盒
const BBOX = SENSORS.reduce(
  (b, s) => ({
    minLng: Math.min(b.minLng, s.lng), maxLng: Math.max(b.maxLng, s.lng),
    minLat: Math.min(b.minLat, s.lat), maxLat: Math.max(b.maxLat, s.lat),
  }),
  { minLng: Infinity, maxLng: -Infinity, minLat: Infinity, maxLat: -Infinity }
);

// 预处理：只计算一次，不在渲染循环中重建
const SENSOR_EDATA = SENSORS.map(s => ({ value: [s.lng, s.lat], sensor: s }));
const EDGE_EDATA   = EDGES.map(e => {
  const src = SENSOR_MAP[e.from];
  const tgt = SENSOR_MAP[e.to];
  return src && tgt ? { coords: [[src.lng, src.lat], [tgt.lng, tgt.lat]] } : null;
}).filter(Boolean);

const DEFAULT_LAYERS = { sensors: true, edges: true };

// ============================================================
// Tooltip 浮层（React 自定义样式，替代 ECharts 默认 tooltip）
// ============================================================
function SensorTooltip({ sensor, x, y }) {
  if (!sensor) return null;
  return (
    <div style={{
      position: 'absolute', left: x + 14, top: y - 14,
      background: 'rgba(6,14,30,0.97)', border: '1px solid rgba(0,195,255,0.45)',
      borderRadius: 8, padding: '10px 14px', pointerEvents: 'none', zIndex: 1000, minWidth: 190,
      backdropFilter: 'blur(12px)', boxShadow: '0 6px 24px rgba(0,0,0,0.7)',
    }}>
      <div style={{ position: 'absolute', top: 0, left: 14, right: 14, height: 1.5,
        background: 'linear-gradient(90deg,transparent,#00c3ff 40%,#00ffc8 60%,transparent)' }} />
      <div style={{ fontSize: 9, color: 'rgba(0,195,255,0.5)', marginBottom: 3 }}>METR-LA · 点击定位</div>
      <div style={{ fontSize: 14, color: '#e0f0ff', fontWeight: 700, marginBottom: 8 }}>
        传感器 #{sensor.index}
        <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', fontWeight: 400, marginLeft: 8 }}>
          ID {sensor.id}
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px 14px' }}>
        {[{ k: 'Latitude', v: sensor.lat.toFixed(6) }, { k: 'Longitude', v: sensor.lng.toFixed(6) }].map(it => (
          <div key={it.k}>
            <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.3)', marginBottom: 1 }}>{it.k}</div>
            <div style={{ fontSize: 12, color: '#00ffc8', fontFamily: 'monospace' }}>{it.v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================
// 导航控件
// ============================================================
function NavControls({ zoom, onZoom, onFitAll, onNorth }) {
  const btn = (accent = false) => ({
    width: 34, height: 34, borderRadius: 6, cursor: 'pointer',
    background: 'rgba(6,16,36,0.92)',
    border: `1px solid ${accent ? 'rgba(0,195,255,0.5)' : 'rgba(0,195,255,0.28)'}`,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    color: accent ? '#00c3ff' : 'rgba(255,255,255,0.75)',
    backdropFilter: 'blur(8px)', flexShrink: 0,
  });
  return (
    <div style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
      zIndex: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <button onClick={onNorth} title="正北" style={btn(true)}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <path d="M9 2.5L10.5 8H7.5L9 2.5Z" fill="#ff4040"/>
          <path d="M9 15.5L7.5 10H10.5L9 15.5Z" fill="rgba(255,255,255,0.4)"/>
          <circle cx="9" cy="9" r="1.5" fill="#00c3ff"/>
        </svg>
      </button>
      <button onClick={() => onZoom(1)}  title="放大" style={{ ...btn(), fontSize: 20, fontWeight: 300 }}>+</button>
      <div style={{ ...btn(), cursor: 'default', fontSize: 9, color: 'rgba(0,195,255,0.8)', fontFamily: 'monospace', height: 26 }}>
        z{zoom?.toFixed(1)}
      </div>
      <button onClick={() => onZoom(-1)} title="缩小" style={{ ...btn(), fontSize: 22, fontWeight: 200 }}>−</button>
      <button onClick={onFitAll} title="全览所有传感器" style={btn()}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <rect x="1" y="1" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.4"/>
          <rect x="9" y="1" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.4"/>
          <rect x="1" y="9" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.4"/>
          <rect x="9" y="9" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.4"/>
        </svg>
      </button>
    </div>
  );
}

// ============================================================
// 图层控制
// ============================================================
function LayerControls({ layers, onToggle }) {
  const defs = [
    { id: 'sensors', label: `传感器节点 (${SENSORS.length})`, color: '#00c3ff' },
    { id: 'edges',   label: `路网连接 (${EDGES.length})`,     color: '#3399dd' },
  ];
  return (
    <div style={{ position: 'absolute', top: 12, left: 12, zIndex: 10 }}>
      <div style={{ background: 'rgba(6,14,30,0.92)', border: '1px solid rgba(0,195,255,0.25)',
        borderRadius: 6, padding: 10, backdropFilter: 'blur(10px)' }}>
        <div style={{ fontSize: 9, color: 'rgba(0,195,255,0.6)', marginBottom: 8, fontWeight: 600,
          textTransform: 'uppercase', letterSpacing: '0.1em' }}>METR-LA 图层</div>
        {defs.map(l => (
          <div key={l.id} onClick={() => onToggle(l.id)}
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', cursor: 'pointer',
              opacity: layers[l.id] ? 1 : 0.35 }}>
            <div style={{ width: 22, height: 10, borderRadius: 2,
              background: layers[l.id] ? l.color : 'rgba(255,255,255,0.15)',
              boxShadow: layers[l.id] ? `0 0 5px ${l.color}60` : 'none' }} />
            <span style={{ fontSize: 11, color: layers[l.id] ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.3)' }}>
              {l.label}
            </span>
          </div>
        ))}
        <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.07)',
          fontSize: 9, color: 'rgba(255,255,255,0.28)', lineHeight: 1.6 }}>
          源: DCRNN METR-LA<br/>距离阈值: ≤5000m
        </div>
      </div>
    </div>
  );
}

// ============================================================
// 统计浮层
// ============================================================
function StatsBar({ zoom, selectedId }) {
  const items = [
    { k: '传感器', v: SENSORS.length,     u: '个', c: '#00c3ff' },
    { k: '路网边', v: EDGES.length,        u: '条', c: '#3399dd' },
    { k: '缩放',   v: zoom?.toFixed(1),   u: '',   c: '#00ffc8' },
  ];
  if (selectedId !== null) items.push({ k: '已选中', v: `#${selectedId}`, u: '', c: '#ffd060' });
  return (
    <div style={{ position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)',
      zIndex: 10, display: 'flex', gap: 6 }}>
      {items.map(it => (
        <div key={it.k} style={{ background: 'rgba(6,14,30,0.88)', border: `1px solid ${it.c}28`,
          borderRadius: 5, padding: '5px 11px', backdropFilter: 'blur(10px)', textAlign: 'center', minWidth: 62 }}>
          <div style={{ fontSize: 15, fontFamily: 'monospace', fontWeight: 700, color: it.c, lineHeight: 1.2 }}>
            {it.v}<span style={{ fontSize: 9, opacity: 0.6, marginLeft: 2 }}>{it.u}</span>
          </div>
          <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.36)', marginTop: 2 }}>{it.k}</div>
        </div>
      ))}
    </div>
  );
}

// ============================================================
// MAIN MAP VIEW
// ============================================================
export default function MapView() {
  const wrapRef    = useRef(null);   // 最外层容器（UI overlay 基准）
  const chartRef   = useRef(null);   // ECharts 挂载 div
  const ecRef      = useRef(null);   // ECharts 实例
  const amapRef    = useRef(null);   // AMap 实例（从 ECharts 组件取出）

  const [zoom,       setZoom]       = useState(10.5);
  const [center,     setCenter]     = useState({ lng: MAP_CENTER[0], lat: MAP_CENTER[1] });
  const [tooltip,    setTooltip]    = useState(null);   // { sensor, x, y }
  const [selectedId, setSelectedId] = useState(null);
  const [layerVis,   setLayerVis]   = useState(DEFAULT_LAYERS);

  // ── 初始化 ECharts + AMap ──────────────────────────────────
  useEffect(() => {
    let alive = true;
    let roInstance = null;

    // echarts-extension-amap 在 setOption 时同步访问 window.AMap，
    // 必须先确认 AMap 脚本已加载完毕再调用 setOption
    ensureAMap().then(() => {
      if (!alive || !chartRef.current) return;

      // React StrictMode 会双调用 effect，防止重复 init
      const chart = echarts.getInstanceByDom(chartRef.current)
        ?? echarts.init(chartRef.current, null, { renderer: 'canvas' });
      ecRef.current = chart;

      chart.setOption({
        amap: {
          // AMap 已由 ensureAMap 手动加载，扩展直接使用 window.AMap，不需要传 key
          center:                  [MAP_CENTER[0], MAP_CENTER[1]],
          zoom:                    10.5,
          mapStyle:                'amap://styles/dark',
          resizeEnable:            true,
          renderOnMoving:          true,   // 拖动/缩放过程中实时渲染
          echartsLayerInteractive: true,
        },
        legend: { show: false, data: ['edges', 'sensors'] },
        series: [
          {
            name:             'edges',
            type:             'lines',
            coordinateSystem: 'amap',
            data:             EDGE_EDATA,
            lineStyle:        { color: '#1a6fa0', opacity: 0.55, width: 1 },
            silent:           true,
            zlevel:           10,
          },
          {
            name:             'sensors',
            type:             'effectScatter',
            coordinateSystem: 'amap',
            data:             SENSOR_EDATA,
            symbolSize:       7,
            showEffectOn:     'render',
            rippleEffect:     { brushType: 'stroke', period: 3, scale: 2.8 },
            itemStyle:        { color: '#00c3ff', shadowBlur: 6, shadowColor: '#00c3ff88' },
            emphasis:         { itemStyle: { color: '#ffd060', shadowColor: '#ffd06088' } },
            zlevel:           20,
          },
        ],
      });

      // ── 获取 AMap 实例并绑定视角同步事件 ───────────────────────
      function tryBindAMap() {
        try {
          const amapComp = chart.getModel().getComponent('amap');
          if (!amapComp) return false;
          const amap = amapComp.getAMap();
          if (!amap) return false;
          amapRef.current = amap;
          function syncView() {
            const c = amap.getCenter();
            setZoom(amap.getZoom());
            setCenter({ lng: c.lng, lat: c.lat });
          }
          amap.on('mapmove',    syncView);
          amap.on('zoomchange', syncView);
          return true;
        } catch { return false; }
      }
      let bound = false;
      chart.on('rendered', () => { if (!bound) bound = tryBindAMap(); });

      // ── 悬停 Tooltip ──────────────────────────────────────────
      chart.on('mouseover', (params) => {
        if (params.data?.sensor) {
          setTooltip({ sensor: params.data.sensor, x: params.event.offsetX, y: params.event.offsetY });
          chartRef.current.style.cursor = 'pointer';
        }
      });
      chart.on('mouseout', () => {
        setTooltip(null);
        if (chartRef.current) chartRef.current.style.cursor = 'grab';
      });

      // ── 点击飞行定位 ───────────────────────────────────────────
      chart.on('click', (params) => {
        if (!params.data?.sensor) return;
        const s = params.data.sensor;
        setSelectedId(s.index);
        const amap = amapRef.current;
        if (amap) amap.setZoomAndCenter(Math.max(amap.getZoom(), 14), [s.lng, s.lat]);
      });

      // ── 容器尺寸自适应 ─────────────────────────────────────────
      roInstance = new ResizeObserver(() => chart.resize());
      roInstance.observe(chartRef.current);

    }).catch(err => console.error('[MapView]', err));

    return () => {
      alive = false;
      roInstance?.disconnect();
      ecRef.current?.dispose();
      ecRef.current   = null;
      amapRef.current = null;
    };
  }, []);

  // ── 图层显隐（legend dispatch） ────────────────────────────
  useEffect(() => {
    const chart = ecRef.current;
    if (!chart) return;
    ['edges', 'sensors'].forEach(name => {
      chart.dispatchAction({
        type: layerVis[name] ? 'legendSelect' : 'legendUnSelect',
        name,
      });
    });
  }, [layerVis]);

  // ── 导航控件回调 ───────────────────────────────────────────
  const handleZoom = useCallback((dz) => {
    const amap = amapRef.current;
    if (!amap) return;
    amap.setZoom(Math.min(Math.max(amap.getZoom() + dz, 3), 20));
  }, []);

  const handleFitAll = useCallback(() => {
    const amap = amapRef.current;
    if (!amap) return;
    const cx = (BBOX.minLng + BBOX.maxLng) / 2;
    const cy = (BBOX.minLat + BBOX.maxLat) / 2;
    amap.setZoomAndCenter(10.2, [cx, cy]);
  }, []);

  const handleNorth = useCallback(() => {
    const amap = amapRef.current;
    if (amap) amap.setRotation(0);
  }, []);

  const handleLayerToggle = useCallback((id) => {
    setLayerVis(p => ({ ...p, [id]: !p[id] }));
  }, []);

  // ── 渲染 ──────────────────────────────────────────────────
  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: '#020813' }}>

      {/* ECharts 容器（AMap + 图表系列均在此内部） */}
      <div ref={chartRef} style={{ position: 'absolute', inset: 0 }} />

      {/* 扫描线 */}
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 5,
        background: 'repeating-linear-gradient(0deg,transparent,transparent 3px,rgba(0,195,255,0.012) 3px,rgba(0,195,255,0.012) 4px)' }} />
      {/* 暗角 */}
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 5,
        background: 'radial-gradient(ellipse at center,transparent 45%,rgba(2,8,20,0.72) 100%)' }} />
      {/* 顶部光线 */}
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, zIndex: 6, pointerEvents: 'none',
        background: 'linear-gradient(90deg,transparent,rgba(0,195,255,0.8) 30%,rgba(0,255,200,0.8) 70%,transparent)',
        boxShadow: '0 0 14px 2px rgba(0,195,255,0.2)' }} />

      <StatsBar zoom={zoom} selectedId={selectedId} />
      <LayerControls layers={layerVis} onToggle={handleLayerToggle} />
      <NavControls zoom={zoom} onZoom={handleZoom} onFitAll={handleFitAll} onNorth={handleNorth} />
      <SensorTooltip {...(tooltip || {})} />

      {/* 已选中传感器信息条 */}
      {selectedId !== null && (() => {
        const s = SENSORS[selectedId];
        return (
          <div style={{ position: 'absolute', bottom: 30, left: '50%', transform: 'translateX(-50%)',
            background: 'rgba(40,30,4,0.95)', border: '1px solid rgba(255,200,0,0.5)',
            borderRadius: 5, padding: '4px 14px', fontSize: 10, color: '#ffd060',
            fontFamily: 'monospace', whiteSpace: 'nowrap', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', gap: 12, zIndex: 10 }}>
            <span style={{ color: 'rgba(255,200,0,0.55)', fontSize: 9 }}>已选中</span>
            <strong>#{s.index}</strong>
            <span style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9 }}>ID {s.id}</span>
            <span>{s.lat.toFixed(6)}°N</span>
            <span>{Math.abs(s.lng).toFixed(6)}°W</span>
            <span onClick={() => setSelectedId(null)}
              style={{ cursor: 'pointer', color: 'rgba(255,200,0,0.4)', fontSize: 12, marginLeft: 4 }}>✕</span>
          </div>
        );
      })()}

      {/* 坐标信息 */}
      <div style={{ position: 'absolute', bottom: 10, left: '50%', transform: 'translateX(-50%)',
        background: 'rgba(6,14,30,0.85)', border: '1px solid rgba(0,195,255,0.14)',
        borderRadius: 4, padding: '3px 12px', fontSize: 9, color: 'rgba(0,195,255,0.62)',
        fontFamily: 'monospace', zIndex: 10, whiteSpace: 'nowrap', backdropFilter: 'blur(6px)' }}>
        {center.lng.toFixed(5)}°W · {center.lat.toFixed(5)}°N · Z{zoom?.toFixed(1)} ·{' '}
        <span style={{ color: 'rgba(0,255,200,0.55)' }}>ECharts · AMap · METR-LA</span>
      </div>
    </div>
  );
}
