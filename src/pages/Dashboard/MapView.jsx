import { useState, useCallback, useEffect } from 'react';
import DeckGL from '@deck.gl/react';
import { ScatterplotLayer, PathLayer, ArcLayer, TextLayer } from '@deck.gl/layers';
import Map from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import { ALL_SENSORS, HIGHWAY_PATHS, CONGESTION_ARCS, PEMS_DATASETS } from '../../data/trafficData';

// ============================================================
// 内嵌地图样式 (MapLibre GL Style Spec — 纯 JS 对象)
//
// 修复历史：
//  v1 CARTO vector style.json  → 国内 CDN 被墙，加载超时黑屏
//  v2 Esri raster {z}/{y}/{x}  → 海外服务器慢，回退黑屏
//  v3 (当前) CARTO 栅格瓦片 PNG  → 标准 XYZ {z}/{x}/{y}.png，
//     国内 CDN 可用，无需 style.json，无 WebGL 上下文阻塞
// ============================================================

/**
 * CARTO 免费栅格瓦片 (PNG, 标准 XYZ 格式)
 * 多子域负载均衡：a/b/c/d.basemaps.cartocdn.com
 * 无需 API Key，CORS 开放
 */
const CARTO_TILES = {
  darkAll:      ['a','b','c','d'].map(s => `https://${s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png`),
  darkNoLabels: ['a','b','c','d'].map(s => `https://${s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}.png`),
  voyager:      ['a','b','c','d'].map(s => `https://${s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png`),
  positron:     ['a','b','c','d'].map(s => `https://${s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png`),
};

/**
 * 高德地图栅格瓦片 — 国内直连，毫秒级加载，无跨域
 * style=8: 工业风路网底图，建筑/道路对比度强
 */
const GAODE_TILES = [
  'https://wprd01.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}&lang=zh_cn&size=1&scl=1&style=8',
  'https://wprd02.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}&lang=zh_cn&size=1&scl=1&style=8',
  'https://wprd03.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}&lang=zh_cn&size=1&scl=1&style=8',
  'https://wprd04.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}&lang=zh_cn&size=1&scl=1&style=8',
];

/** 样式工厂：栅格瓦片 + MapLibre raster 滤镜 */
function makeBaseStyle(tiles, paint = {}, bg = '#040c1a') {
  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tiles,
        tileSize: 256,
        minzoom: 0,
        maxzoom: 19,
        attribution: '© CARTO · © OpenStreetMap',
      },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': bg } },
      { id: 'base-tiles', type: 'raster', source: 'basemap', paint: { 'raster-opacity': 0.85, ...paint } },
    ],
  };
}

// ─── 五种内嵌样式 ────────────────────────────────────────────

const STYLE_SPECS = {
  /**
   * 深蓝赛博 [默认] — CARTO Dark Matter + 蓝青色调
   * 效果：深色城市路网，路网边缘呈蓝色发光感
   */
  'cyber-dark': makeBaseStyle(CARTO_TILES.darkAll, {
    'raster-opacity': 0.88,
    'raster-contrast': 0.1,
    'raster-hue-rotate': 198,   // 蓝青偏移
    'raster-saturation': -0.2,
  }, '#040c1a'),

  /**
   * 深色无标签 — CARTO Dark (No Labels) + 强蓝偏移
   * 突出 Deck.gl 数据层，底图只作地形参考
   */
  'dark-nolabels': makeBaseStyle(CARTO_TILES.darkNoLabels, {
    'raster-opacity': 0.75,
    'raster-contrast': 0.15,
    'raster-hue-rotate': 210,
    'raster-saturation': -0.3,
    'raster-brightness-max': 0.85,
  }, '#030912'),

  /**
   * Voyager 标准 — CARTO Voyager 彩色路网 + 暗色压低
   */
  'voyager': makeBaseStyle(CARTO_TILES.voyager, {
    'raster-opacity': 0.82,
    'raster-brightness-max': 0.8,
    'raster-saturation': -0.1,
  }, '#1a2030'),

  /**
   * Positron 浅色 — CARTO Light，白天/演示模式
   */
  'positron': makeBaseStyle(CARTO_TILES.positron, {
    'raster-opacity': 0.92,
    'raster-saturation': -0.05,
  }, '#f0f0eb'),

  /**
   * 高德工业风 — 国内直连，深色路网高对比，毫秒级加载
   * 最适合国内演示环境，无 CARTO CDN 延迟
   */
  'gaode-industrial': makeBaseStyle(GAODE_TILES, {
    'raster-opacity': 0.85,
    'raster-contrast': 0.15,
    'raster-hue-rotate': -5,  // 微调色相契合深蓝赛博色调
    'raster-brightness-max': 0.9,
  }, '#040c1a'),

  /**
   * 纯黑底板 — 无地图瓦片，仅 Deck.gl 数据图层
   */
  'pure-black': {
    version: 8,
    sources: {},
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#060d1a' } }],
  },
};

// 地图样式元数据（UI 渲染用）
const MAP_STYLES = {
  'cyber-dark':        { id: 'cyber-dark',        label: 'Cyber Dark',      labelCn: '深蓝赛博 ★',  accent: '#00c3ff', preview: '#0a1828', roadColor: '#1e4a7a' },
  'gaode-industrial':  { id: 'gaode-industrial',  label: 'Gaode Industrial', labelCn: '高德工业风⚡', accent: '#00ffc8', preview: '#0d1520', roadColor: '#1a3a5a' },
  'dark-nolabels':     { id: 'dark-nolabels',     label: 'Dark No Labels',   labelCn: '深色无标签',   accent: '#4488ff', preview: '#050f1e', roadColor: '#0d2a50' },
  'voyager':           { id: 'voyager',           label: 'Voyager',          labelCn: '标准路网',     accent: '#ff9500', preview: '#2a3040', roadColor: '#4a6080' },
  'positron':          { id: 'positron',          label: 'Positron',         labelCn: '浅色',         accent: '#0066cc', preview: '#f0f0eb', roadColor: '#c0c8d0' },
  'pure-black':        { id: 'pure-black',        label: 'Pure Black',       labelCn: '纯黑(无图)',   accent: '#445566', preview: '#060d1a', roadColor: 'none' },
};

// ============================================================
const INITIAL_VIEW_STATE = {
  longitude: -118.45,
  latitude: 34.10,
  zoom: 8.5,
  pitch: 45,
  bearing: -10,
  transitionDuration: 1000,
};

const REGION_VIEWS = {
  PEMS03: { longitude: -118.243, latitude: 34.052, zoom: 9.5, pitch: 45, bearing: -10 },
  PEMS04: { longitude: -122.278, latitude: 37.771, zoom: 10,  pitch: 45, bearing: 10 },
  PEMS07: { longitude: -118.412, latitude: 34.198, zoom: 9,   pitch: 45, bearing: -15 },
  PEMS08: { longitude: -117.290, latitude: 34.106, zoom: 10.5,pitch: 45, bearing: 5 },
  ALL:    { longitude: -119.0,   latitude: 35.5,   zoom: 6.8, pitch: 30, bearing: 0 },
};

const DEFAULT_LAYERS = { sensors: true, highways: true, arcs: true, text: false };

// ============================================================
// TOOLTIP
// ============================================================
function MapTooltip({ info }) {
  if (!info?.object) return null;
  const { x, y, object } = info;
  return (
    <div style={{
      position: 'absolute', left: x + 14, top: y - 14,
      background: 'rgba(6, 14, 30, 0.97)',
      border: '1px solid rgba(0,195,255,0.45)',
      borderRadius: 8, padding: '10px 14px',
      pointerEvents: 'none', zIndex: 1000, minWidth: 190,
      backdropFilter: 'blur(12px)',
      boxShadow: '0 6px 24px rgba(0,0,0,0.7), 0 0 16px rgba(0,195,255,0.1)',
    }}>
      <div style={{
        position: 'absolute', top: 0, left: 14, right: 14, height: 1.5,
        background: 'linear-gradient(90deg, transparent, #00c3ff 40%, #00ffc8 60%, transparent)',
      }} />
      {object.dataset && (
        <div style={{ fontSize: 10, color: 'rgba(0,195,255,0.7)', marginBottom: 4, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
          {object.dataset} · 传感器节点
        </div>
      )}
      {object.name && (
        <div style={{ fontSize: 12, color: '#e0f0ff', marginBottom: 6, fontWeight: 600 }}>{object.name}</div>
      )}
      {object.speed !== undefined && (
        <div style={{ display: 'flex', gap: 18, marginBottom: 6 }}>
          {[
            { k: '车速', v: object.speed, u: 'km/h', c: '#00c3ff' },
            { k: '流量', v: object.flow,  u: '辆/h',  c: '#00ffc8' },
          ].map(it => (
            <div key={it.k}>
              <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.4)', marginBottom: 2 }}>{it.k}</div>
              <div style={{ fontSize: 18, fontFamily: 'var(--font-num)', fontWeight: 700, color: it.c, lineHeight: 1 }}>
                {it.v}<span style={{ fontSize: 10, marginLeft: 3, opacity: 0.7 }}>{it.u}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      {object.congestion && (() => {
        const MAP = { severe: ['严重拥堵','#ff3b3b'], heavy: ['重度拥堵','#ff9500'], moderate: ['中度拥堵','#ffd700'], light: ['轻微拥堵','#64dc64'], free: ['畅通','#00c3ff'] };
        const [label, color] = MAP[object.congestion] || ['未知', '#888'];
        return (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 5,
            padding: '3px 10px', borderRadius: 4, fontSize: 10, fontWeight: 600,
            background: `${color}20`, color, border: `1px solid ${color}40`,
          }}>
            <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'currentColor' }} />
            {label}
          </span>
        );
      })()}
    </div>
  );
}

// ============================================================
// 自定义导航控件 (直接操作 DeckGL viewState)
// ============================================================
function MapNavigationControls({ viewState, onViewStateChange }) {
  const zoom  = v => onViewStateChange(p => ({ ...p, zoom: Math.min(Math.max(p.zoom + v, 0), 22), transitionDuration: 300 }));
  const reset = () => onViewStateChange({ ...INITIAL_VIEW_STATE, transitionDuration: 1200 });
  const north = () => onViewStateChange(p => ({ ...p, bearing: 0, pitch: 0, transitionDuration: 500 }));
  const bearing = Math.round(viewState.bearing || 0);

  const btnStyle = (accent = false) => ({
    width: 34, height: 34,
    background: 'rgba(6, 16, 36, 0.92)',
    border: `1px solid ${accent ? 'rgba(0,195,255,0.5)' : 'rgba(0,195,255,0.28)'}`,
    borderRadius: 6, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    color: accent ? '#00c3ff' : 'rgba(255,255,255,0.75)',
    backdropFilter: 'blur(8px)', transition: 'all 0.2s',
    flexShrink: 0,
  });

  return (
    <div style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', zIndex: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
      {/* Compass */}
      <button onClick={north} title="正北方向" style={btnStyle(true)}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none"
          style={{ transform: `rotate(${-bearing}deg)`, transition: 'transform 0.45s ease' }}>
          <path d="M9 2.5L10.5 8H7.5L9 2.5Z" fill="#ff4040" />
          <path d="M9 15.5L7.5 10H10.5L9 15.5Z" fill="rgba(255,255,255,0.4)" />
          <circle cx="9" cy="9" r="1.5" fill="#00c3ff" />
        </svg>
      </button>
      {/* Zoom In */}
      <button onClick={() => zoom(1)} title="放大" style={{ ...btnStyle(), fontSize: 20, fontWeight: 300, lineHeight: 1 }}>+</button>
      {/* Zoom display */}
      <div style={{ ...btnStyle(), cursor: 'default', fontSize: 9, color: 'rgba(0,195,255,0.8)', fontFamily: 'var(--font-mono)', height: 26 }}>
        z{viewState.zoom?.toFixed(1)}
      </div>
      {/* Zoom Out */}
      <button onClick={() => zoom(-1)} title="缩小" style={{ ...btnStyle(), fontSize: 22, fontWeight: 200, lineHeight: 1 }}>−</button>
      {/* Reset */}
      <button onClick={reset} title="复位视角" style={btnStyle()}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M7 1.5C4 1.5 1.5 4 1.5 7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M1.5 4.5L1.5 7.5L4.5 7.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7 12.5C10 12.5 12.5 10 12.5 7" stroke="rgba(0,195,255,0.6)" strokeWidth="1.3" strokeLinecap="round" />
          <circle cx="7" cy="7" r="1.5" fill="rgba(0,195,255,0.8)" />
        </svg>
      </button>
    </div>
  );
}

// ============================================================
// 底图样式切换器
// ============================================================
function BasemapSwitcher({ activeStyle, onStyleChange }) {
  const [open, setOpen] = useState(false);
  const cur = MAP_STYLES[activeStyle];

  return (
    <div style={{ position: 'absolute', bottom: 46, left: 12, zIndex: 12 }}>
      {/* Dropdown */}
      {open && (
        <div style={{
          background: 'rgba(6, 14, 30, 0.97)',
          border: '1px solid rgba(0,195,255,0.28)',
          borderRadius: 7, padding: 8, marginBottom: 6,
          backdropFilter: 'blur(12px)',
          boxShadow: '0 6px 28px rgba(0,0,0,0.5)',
          width: 178,
        }}>
          <div style={{ fontSize: 9, color: 'rgba(0,195,255,0.55)', marginBottom: 7, letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600 }}>
            MapLibre GL · 底图样式
          </div>
          {Object.values(MAP_STYLES).map(s => (
            <button key={s.id} onClick={() => { onStyleChange(s.id); setOpen(false); }} style={{
              display: 'flex', alignItems: 'center', gap: 9, width: '100%',
              padding: '6px 8px', marginBottom: 3,
              background: activeStyle === s.id ? `${s.accent}14` : 'transparent',
              border: `1px solid ${activeStyle === s.id ? `${s.accent}50` : 'rgba(255,255,255,0.06)'}`,
              borderRadius: 5, cursor: 'pointer', textAlign: 'left', transition: 'all 0.15s',
            }}>
              {/* 色块预览 */}
              <div style={{
                width: 22, height: 16, borderRadius: 3, flexShrink: 0,
                background: s.preview,
                border: `1px solid ${activeStyle === s.id ? s.accent : 'rgba(255,255,255,0.12)'}`,
                position: 'relative', overflow: 'hidden',
              }}>
                {s.roadColor !== 'none' && s.roadColor !== '#ccc' && (
                  <>
                    <div style={{ position: 'absolute', top: '35%', left: 0, right: 0, height: 1, background: s.roadColor, opacity: 0.9 }} />
                    <div style={{ position: 'absolute', top: '60%', left: '20%', right: 0, height: 1, background: s.roadColor, opacity: 0.7 }} />
                  </>
                )}
                {activeStyle === s.id && (
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ fontSize: 9, color: s.accent }}>✓</span>
                  </div>
                )}
              </div>
              <div>
                <div style={{ fontSize: 11, color: activeStyle === s.id ? s.accent : 'rgba(255,255,255,0.72)', fontWeight: activeStyle === s.id ? 600 : 400 }}>
                  {s.label}
                </div>
                <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.32)', marginTop: 1 }}>{s.labelCn}</div>
              </div>
            </button>
          ))}
          <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid rgba(0,195,255,0.1)', fontSize: 9, color: 'rgba(255,255,255,0.25)', textAlign: 'center' }}>
            © AutoNavi · MapLibre GL JS
          </div>
        </div>
      )}
      {/* Toggle Button */}
      <button onClick={() => setOpen(o => !o)} style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px',
        background: 'rgba(6, 14, 30, 0.92)',
        border: `1px solid ${open ? 'rgba(0,195,255,0.55)' : 'rgba(0,195,255,0.28)'}`,
        borderRadius: 5, cursor: 'pointer',
        backdropFilter: 'blur(8px)', transition: 'all 0.2s',
      }}>
        <div style={{
          width: 14, height: 10, borderRadius: 2, background: cur.preview,
          border: `1px solid ${cur.roadColor !== 'none' ? cur.roadColor : 'rgba(255,255,255,0.2)'}`,
          flexShrink: 0,
        }} />
        <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.75)', whiteSpace: 'nowrap' }}>{cur.label}</span>
        <span style={{ fontSize: 8, color: 'rgba(0,195,255,0.55)', marginLeft: 2 }}>{open ? '▲' : '▼'}</span>
      </button>
    </div>
  );
}

// ============================================================
// LAYER CONTROLS
// ============================================================
function LayerControls({ layers, onToggle, activeRegion, onRegionChange }) {
  const layerDefs = [
    { id: 'sensors', label: '传感器节点', color: '#00c3ff' },
    { id: 'highways', label: '路网状态',   color: '#ff6060' },
    { id: 'arcs',    label: '拥堵传导',   color: '#ff9500' },
    { id: 'text',    label: '路段标签',   color: '#aaccff' },
  ];

  return (
    <div style={{ position: 'absolute', top: 12, left: 12, zIndex: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {/* 数据集视角 */}
      <div style={{
        background: 'rgba(6, 14, 30, 0.92)',
        border: '1px solid rgba(0,195,255,0.25)',
        borderRadius: 6, padding: 10,
        backdropFilter: 'blur(10px)',
        boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
      }}>
        <div style={{ fontSize: 9, color: 'rgba(0,195,255,0.6)', marginBottom: 7, letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600 }}>
          数据集视角
        </div>
        {Object.entries(PEMS_DATASETS).map(([key, ds]) => (
          <button key={key} onClick={() => onRegionChange(key)} style={{
            display: 'flex', alignItems: 'center', gap: 8, width: '100%',
            padding: '5px 8px', marginBottom: 3,
            background: activeRegion === key ? `rgba(${ds.color.join(',')},0.1)` : 'transparent',
            border: `1px solid ${activeRegion === key ? `rgba(${ds.color.join(',')},0.5)` : 'rgba(255,255,255,0.06)'}`,
            borderRadius: 4, cursor: 'pointer', fontSize: 11,
            color: activeRegion === key ? `rgb(${ds.color.join(',')})` : 'rgba(255,255,255,0.55)',
            textAlign: 'left', transition: 'all 0.2s', fontFamily: 'var(--font-sans)',
          }}>
            <span style={{
              width: 7, height: 7, borderRadius: '50%',
              background: `rgb(${ds.color.join(',')})`,
              boxShadow: activeRegion === key ? `0 0 7px rgb(${ds.color.join(',')})` : 'none',
              flexShrink: 0, transition: 'box-shadow 0.2s',
            }} />
            <span style={{ flex: 1 }}>{ds.name}</span>
            <span style={{ color: 'rgba(255,255,255,0.28)', fontSize: 9 }}>{ds.sensors}</span>
          </button>
        ))}
        <button onClick={() => onRegionChange('ALL')} style={{
          display: 'flex', alignItems: 'center', gap: 8, width: '100%',
          padding: '5px 8px',
          background: activeRegion === 'ALL' ? 'rgba(0,195,255,0.1)' : 'transparent',
          border: `1px solid ${activeRegion === 'ALL' ? 'rgba(0,195,255,0.5)' : 'rgba(255,255,255,0.06)'}`,
          borderRadius: 4, cursor: 'pointer', fontSize: 11,
          color: activeRegion === 'ALL' ? '#00c3ff' : 'rgba(255,255,255,0.55)',
          transition: 'all 0.2s', fontFamily: 'var(--font-sans)',
        }}>
          <span style={{
            width: 7, height: 7, borderRadius: 2,
            background: 'linear-gradient(135deg, #00c3ff, #39ff6a)',
            boxShadow: activeRegion === 'ALL' ? '0 0 7px #00c3ff' : 'none',
          }} />
          全区总览
        </button>
      </div>

      {/* 图层控制 */}
      <div style={{
        background: 'rgba(6, 14, 30, 0.92)',
        border: '1px solid rgba(0,195,255,0.25)',
        borderRadius: 6, padding: 10,
        backdropFilter: 'blur(10px)',
        boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
      }}>
        <div style={{ fontSize: 9, color: 'rgba(0,195,255,0.6)', marginBottom: 7, letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600 }}>
          图层控制
        </div>
        {layerDefs.map(layer => (
          <div key={layer.id} onClick={() => onToggle(layer.id)} style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '5px 0', cursor: 'pointer',
            opacity: layers[layer.id] ? 1 : 0.32, transition: 'opacity 0.2s',
          }}>
            <div style={{
              width: 22, height: 11, borderRadius: 2,
              background: layers[layer.id] ? layer.color : 'rgba(255,255,255,0.18)',
              boxShadow: layers[layer.id] ? `0 0 6px ${layer.color}60` : 'none',
              flexShrink: 0, transition: 'all 0.2s',
            }} />
            <span style={{ fontSize: 11, color: layers[layer.id] ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.32)', transition: 'color 0.2s' }}>
              {layer.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================
// MAP LEGEND
// ============================================================
function MapLegend() {
  const items = [
    { label: '严重拥堵 <25 km/h', color: '#ff1e1e' },
    { label: '重度拥堵 25-40',     color: '#ff5a00' },
    { label: '中度拥堵 40-55',     color: '#ffc800' },
    { label: '轻微拥堵 55-65',     color: '#64dc64' },
    { label: '畅通 >65 km/h',      color: '#00c3ff' },
  ];
  return (
    <div style={{
      position: 'absolute', bottom: 46, right: 54, zIndex: 10,
      background: 'rgba(6, 14, 30, 0.92)',
      border: '1px solid rgba(0,195,255,0.25)',
      borderRadius: 6, padding: '8px 12px',
      backdropFilter: 'blur(10px)',
      boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
    }}>
      <div style={{ fontSize: 9, color: 'rgba(0,195,255,0.6)', marginBottom: 7, letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600 }}>
        拥堵等级
      </div>
      {items.map(s => (
        <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <div style={{ width: 26, height: 3, background: s.color, borderRadius: 2, boxShadow: `0 0 5px ${s.color}80`, flexShrink: 0 }} />
          <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.58)' }}>{s.label}</span>
        </div>
      ))}
    </div>
  );
}

// ============================================================
// STATS OVERLAY
// ============================================================
function MapStatsOverlay({ sensors, activeRegion }) {
  const list = activeRegion === 'ALL' ? sensors : sensors.filter(s => s.dataset === activeRegion);
  const counts = list.reduce((a, s) => { a[s.congestion] = (a[s.congestion] || 0) + 1; return a; }, {});
  const total = list.length;
  const cong = total ? Math.round(((counts.severe || 0) + (counts.heavy || 0)) / total * 100) : 0;
  const avg = total ? Math.round(list.reduce((s, x) => s + x.speed, 0) / total) : 0;

  return (
    <div style={{ position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 10, display: 'flex', gap: 7 }}>
      {[
        { k: '监测点', v: total, u: '个', c: '#00c3ff' },
        { k: '平均车速', v: avg, u: 'km/h', c: '#00ffc8' },
        { k: '拥堵占比', v: cong, u: '%', c: cong > 40 ? '#ff5a00' : cong > 20 ? '#ffc800' : '#64dc64' },
        { k: '严重拥堵', v: counts.severe || 0, u: '处', c: '#ff1e1e' },
      ].map(it => (
        <div key={it.k} style={{
          background: 'rgba(6, 14, 30, 0.88)',
          border: `1px solid ${it.c}28`,
          borderRadius: 5, padding: '5px 12px',
          backdropFilter: 'blur(10px)',
          textAlign: 'center', minWidth: 68,
        }}>
          <div style={{ fontSize: 15, fontFamily: 'var(--font-num)', fontWeight: 700, color: it.c, lineHeight: 1.2 }}>
            {it.v}<span style={{ fontSize: 9, opacity: 0.65, marginLeft: 2 }}>{it.u}</span>
          </div>
          <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.38)', marginTop: 2 }}>{it.k}</div>
        </div>
      ))}
    </div>
  );
}

// ============================================================
// MAIN MAP VIEW
// ============================================================
export default function MapView({ timeOffset = 0, showPrediction = false }) {
  const [viewState, setViewState]       = useState(INITIAL_VIEW_STATE);
  const [hoverInfo, setHoverInfo]       = useState(null);
  const [layerVisibility, setLayerVisibility] = useState(DEFAULT_LAYERS);
  const [activeRegion, setActiveRegion] = useState('PEMS03');
  const [animFrame, setAnimFrame]       = useState(0);
  const [mapStyleId, setMapStyleId]     = useState('cyber-dark');

  // 修复：用 setInterval(50ms) 替代 requestAnimationFrame
  // 原因：rAF 每秒触发 60 次 setState，霸占主线程导致 MapLibre WebGL 初始化阻塞
  // 50ms ≈ 20FPS，光晕/流光动画视觉上仍然流畅，但主线程压力降低 3x
  useEffect(() => {
    const timer = setInterval(() => {
      setAnimFrame(prev => (prev + 1) % 120);
    }, 50);
    return () => clearInterval(timer);
  }, []);

  const handleRegionChange = useCallback((k) => {
    setActiveRegion(k);
    const t = REGION_VIEWS[k];
    if (t) setViewState(p => ({ ...p, ...t, transitionDuration: 1500 }));
  }, []);

  const handleLayerToggle = useCallback((id) => {
    setLayerVisibility(p => ({ ...p, [id]: !p[id] }));
  }, []);

  const filteredSensors = ALL_SENSORS.map(sensor => {
    const spd = showPrediction
      ? sensor.speed * (1 + (timeOffset / 60) * -0.08 + (Math.random() - 0.5) * 0.05)
      : sensor.speed;
    const c = spd < 25 ? 'severe' : spd < 40 ? 'heavy' : spd < 55 ? 'moderate' : spd < 65 ? 'light' : 'free';
    return { ...sensor, speed: Math.round(spd), congestion: c };
  });

  const layers = [
    layerVisibility.highways && new PathLayer({
      id: 'highway-paths', data: HIGHWAY_PATHS,
      getPath: d => d.path,
      getColor: d => d.color,
      getWidth: d => d.congestion === 'severe' ? 5 : d.congestion === 'heavy' ? 4 : 3,
      widthMinPixels: 2, widthMaxPixels: 8,
      pickable: true, onHover: i => setHoverInfo(i),
      updateTriggers: { getColor: [timeOffset] },
    }),

    layerVisibility.arcs && new ArcLayer({
      id: 'congestion-arcs', data: CONGESTION_ARCS,
      getSourcePosition: d => d.source,
      getTargetPosition: d => d.target,
      getSourceColor: d => [...d.color, Math.floor(110 + 80 * Math.abs(Math.sin(animFrame * 0.08)))],
      getTargetColor: d => [...d.color.slice(0, 3), 35],
      getWidth: d => d.width, widthMinPixels: 1.5,
      pickable: false,
      updateTriggers: { getSourceColor: [animFrame] },
    }),

    layerVisibility.sensors && new ScatterplotLayer({
      id: 'sensors', data: filteredSensors,
      getPosition: d => d.position,
      getColor: d => {
        const a = d.congestion === 'severe' ? 255 : d.congestion === 'heavy' ? 230 : d.congestion === 'moderate' ? 200 : 180;
        return [...d.color, a];
      },
      getRadius: d => d.radius,
      radiusMinPixels: 3, radiusMaxPixels: 12,
      pickable: true, onHover: i => setHoverInfo(i),
      stroked: true, lineWidthMinPixels: 1, getLineColor: [255, 255, 255, 45],
      updateTriggers: { getColor: [timeOffset] },
    }),

    // 严重/重度拥堵脉冲光晕
    layerVisibility.sensors && new ScatterplotLayer({
      id: 'sensors-pulse',
      data: filteredSensors.filter(s => s.congestion === 'severe' || s.congestion === 'heavy'),
      getPosition: d => d.position,
      getColor: d => [...d.color, Math.floor(32 + 26 * Math.sin(animFrame * 0.12))],
      getRadius: d => d.radius * (1.65 + 0.5 * Math.sin(animFrame * 0.10)),
      radiusMinPixels: 5, radiusMaxPixels: 24,
      pickable: false,
      updateTriggers: { getRadius: [animFrame], getColor: [animFrame] },
    }),

    layerVisibility.text && new TextLayer({
      id: 'highway-labels', data: HIGHWAY_PATHS,
      getPosition: d => d.path[Math.floor(d.path.length / 2)],
      getText: d => d.name,
      getSize: 11, getColor: [200, 228, 255, 200],
      fontFamily: 'Monaco, Consolas, monospace', fontWeight: 'bold',
      getTextAnchor: 'middle', getAlignmentBaseline: 'center',
      background: true, getBorderRadius: 3,
      getBackgroundColor: [6, 14, 30, 200],
      backgroundPadding: [4, 2, 4, 2],
    }),
  ].filter(Boolean);

  // 获取当前样式 (URL 字符串 或 样式对象)
  const currentMapStyle = STYLE_SPECS[mapStyleId] ?? STYLE_SPECS['cyber-dark'];

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>

      {/* ── MapLibre GL JS + Deck.gl ── */}
      <DeckGL
        viewState={viewState}
        onViewStateChange={({ viewState: vs }) => setViewState(vs)}
        controller={{ dragPan: true, scrollZoom: true, touchZoom: true, keyboard: false }}
        layers={layers}
        style={{ position: 'absolute', inset: 0 }}
        getCursor={({ isHovering }) => isHovering ? 'crosshair' : 'grab'}
      >
        {/*
          致命修复：{...viewState} 强制底图同步 DeckGL 经纬度和层级
          react-map-gl 新版本中 <Map> 不再自动继承父级 <DeckGL> 的视口状态，
          若不传入 viewState，底图默认初始化在 [0,0]（非洲几内亚湾大海），
          大海上无路网，只渲染背景色 #040c1a —— 即黑屏根因。
          reuseMaps: 防止 React 重绘时 WebGL 上下文丢失
        */}
        <Map
          {...viewState}
          mapStyle={currentMapStyle}
          attributionControl={false}
          reuseMaps
          style={{ width: '100%', height: '100%' }}
        />
      </DeckGL>

      {/* 扫描线叠层 */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 5,
        background: 'repeating-linear-gradient(0deg, transparent, transparent 3px, rgba(0,195,255,0.007) 3px, rgba(0,195,255,0.007) 4px)',
      }} />

      {/* 四角暗角 */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 5,
        background: 'radial-gradient(ellipse at center, transparent 52%, rgba(4,10,24,0.62) 100%)',
      }} />

      {/* 顶部光晕线 */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: 2, zIndex: 6, pointerEvents: 'none',
        background: 'linear-gradient(90deg, transparent, rgba(0,195,255,0.5) 30%, rgba(0,255,200,0.5) 70%, transparent)',
      }} />

      {/* 图层控制 */}
      <LayerControls layers={layerVisibility} onToggle={handleLayerToggle} activeRegion={activeRegion} onRegionChange={handleRegionChange} />

      {/* 实时统计 */}
      <MapStatsOverlay sensors={filteredSensors} activeRegion={activeRegion} />

      {/* 底图切换 */}
      <BasemapSwitcher activeStyle={mapStyleId} onStyleChange={setMapStyleId} />

      {/* 图例 */}
      <MapLegend />

      {/* 导航控件 */}
      <MapNavigationControls viewState={viewState} onViewStateChange={setViewState} />

      {/* Tooltip */}
      <MapTooltip info={hoverInfo} />

      {/* 预测模式标识 */}
      {showPrediction && (
        <div style={{
          position: 'absolute', top: 56, left: '50%', transform: 'translateX(-50%)',
          background: 'rgba(255,149,0,0.12)', border: '1px solid rgba(255,149,0,0.5)',
          borderRadius: 5, padding: '4px 16px', fontSize: 11, color: '#ff9500',
          fontWeight: 600, letterSpacing: '0.06em', zIndex: 20,
          backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', gap: 7,
          boxShadow: '0 0 18px rgba(255,149,0,0.12)',
        }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#ff9500', animation: 'breathe 1s ease-in-out infinite' }} />
          预测模式 · +{timeOffset} 分钟
        </div>
      )}

      {/* 底部坐标信息 */}
      <div style={{
        position: 'absolute', bottom: 10, left: '50%', transform: 'translateX(-50%)',
        background: 'rgba(6,14,30,0.85)', border: '1px solid rgba(0,195,255,0.14)',
        borderRadius: 4, padding: '3px 14px',
        fontSize: 9, color: 'rgba(0,195,255,0.62)',
        fontFamily: 'var(--font-mono)', zIndex: 10, whiteSpace: 'nowrap',
        backdropFilter: 'blur(6px)', letterSpacing: '0.04em',
      }}>
        {viewState.longitude?.toFixed(4)}°W &nbsp;·&nbsp; {viewState.latitude?.toFixed(4)}°N
        &nbsp;·&nbsp; Z{viewState.zoom?.toFixed(1)}
        &nbsp;·&nbsp; ↕{Math.round(viewState.pitch || 0)}°
        &nbsp;·&nbsp; <span style={{ color: 'rgba(0,255,200,0.55)' }}>MapLibre GL · CARTO</span>
      </div>
    </div>
  );
}
