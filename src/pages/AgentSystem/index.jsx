import { useState, useEffect, useRef, useCallback } from 'react';
import ReactECharts from 'echarts-for-react';
import { generateSystemLogs, getAgentResponse, SIMULATION_RESULTS } from '../../data/trafficData';

// ============================================================
// AGENT SYSTEM PAGE
// Real-time agent status + Q&A chat interface
// ============================================================

// ============================================================
// AGENT DEFINITIONS
// ============================================================
const AGENTS = [
  {
    id: 'global',
    name: '全局协调 Agent',
    nameEn: 'Global Coordinator',
    icon: '🌐',
    color: '#00c3ff',
    description: '统筹协调所有子 Agent，分配任务优先级，整合决策方案',
    metrics: { tasks: 12, processed: 8, latency: 6.2, accuracy: 94.5 },
    status: 'running',
    currentTask: '整合信控+交管联合干预方案',
    memory: 68,
    cpu: 42,
  },
  {
    id: 'signal',
    name: '信控优化 Agent',
    nameEn: 'Signal Timing Optimizer',
    icon: '🚦',
    color: '#39ff6a',
    description: '基于 STGNN 预测结果，动态优化路口信号配时方案',
    metrics: { tasks: 8, processed: 6, latency: 4.8, accuracy: 91.2 },
    status: 'processing',
    currentTask: '计算 I-405/I-10 信号时序优化方案',
    memory: 55,
    cpu: 78,
  },
  {
    id: 'traffic',
    name: '交通管控 Agent',
    nameEn: 'Traffic Control',
    icon: '🚔',
    color: '#ff9500',
    description: '执行交通管控措施，包括匝道限流、临时封闭和疏导引导',
    metrics: { tasks: 5, processed: 3, latency: 7.1, accuracy: 89.8 },
    status: 'standby',
    currentTask: '等待信控方案确认，准备匝道限流指令',
    memory: 38,
    cpu: 22,
  },
  {
    id: 'transit',
    name: '公共交通 Agent',
    nameEn: 'Public Transit',
    icon: '🚌',
    color: '#b24bff',
    description: '协调公交、地铁运力调度，优化公共交通路线和发班频率',
    metrics: { tasks: 4, processed: 4, latency: 5.5, accuracy: 93.1 },
    status: 'completed',
    currentTask: '已完成：主要走廊公交运力增加 15%',
    memory: 31,
    cpu: 18,
  },
  {
    id: 'travel',
    name: '出行服务 Agent',
    nameEn: 'Travel Service',
    icon: '📱',
    color: '#ffd700',
    description: '向出行者推送实时路况、分流建议和替代路线引导',
    metrics: { tasks: 6, processed: 5, latency: 3.2, accuracy: 87.6 },
    status: 'running',
    currentTask: '推送分流建议：推荐替代路线 US-101 → SR-134',
    memory: 44,
    cpu: 35,
  },
  {
    id: 'sim',
    name: '仿真评估 Agent',
    nameEn: 'Simulation Evaluator',
    icon: '🔬',
    color: '#ff6b9d',
    description: '利用 SUMO 仿真引擎对 Agent 决策方案进行量化评估验证',
    metrics: { tasks: 3, processed: 2, latency: 9.8, accuracy: 96.4 },
    status: 'processing',
    currentTask: '运行 SUMO 仿真场景 #7，验证联合干预效果',
    memory: 82,
    cpu: 91,
  },
];

const STATUS_CONFIG = {
  running: { label: '运行中', color: '#39ff6a', bg: 'rgba(57,255,106,0.08)', border: 'rgba(57,255,106,0.3)' },
  processing: { label: '处理中', color: '#ff9500', bg: 'rgba(255,149,0,0.08)', border: 'rgba(255,149,0,0.3)' },
  standby: { label: '待命', color: '#00c3ff', bg: 'rgba(0,195,255,0.08)', border: 'rgba(0,195,255,0.2)' },
  completed: { label: '已完成', color: '#7ab8d8', bg: 'rgba(122,184,216,0.05)', border: 'rgba(122,184,216,0.2)' },
  error: { label: '异常', color: '#ff3b3b', bg: 'rgba(255,59,59,0.08)', border: 'rgba(255,59,59,0.3)' },
};

// ============================================================
// AGENT CARD COMPONENT
// ============================================================
function AgentCard({ agent, isSelected, onClick }) {
  const sc = STATUS_CONFIG[agent.status];
  return (
    <div
      onClick={() => onClick(agent.id)}
      className="agent-card"
      style={{
        border: isSelected ? `1px solid ${agent.color}80` : `1px solid ${sc.border}`,
        background: isSelected ? `rgba(${hexToRgb(agent.color)},0.08)` : sc.bg,
        cursor: 'pointer',
        transform: isSelected ? 'none' : undefined,
      }}
    >
      {/* Status bar */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: 2,
        background: `linear-gradient(90deg, transparent, ${agent.color}, transparent)`,
        opacity: agent.status === 'running' || agent.status === 'processing' ? 1 : 0.4,
      }} />

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 8 }}>
        <div style={{
          fontSize: 18, width: 32, height: 32,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: `rgba(${hexToRgb(agent.color)},0.12)`,
          borderRadius: 6,
          border: `1px solid rgba(${hexToRgb(agent.color)},0.3)`,
          flexShrink: 0,
        }}>
          {agent.icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: agent.color, marginBottom: 2 }}>
            {agent.name}
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{agent.nameEn}</div>
        </div>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 4,
          padding: '2px 6px',
          background: sc.bg,
          border: `1px solid ${sc.border}`,
          borderRadius: 10,
          flexShrink: 0,
        }}>
          <span style={{
            width: 5, height: 5, borderRadius: '50%',
            background: sc.color,
            boxShadow: `0 0 5px ${sc.color}`,
            animation: (agent.status === 'running' || agent.status === 'processing') ? 'breathe 1.5s ease-in-out infinite' : 'none',
          }} />
          <span style={{ fontSize: 9, color: sc.color, fontWeight: 600 }}>{sc.label}</span>
        </div>
      </div>

      {/* Current task */}
      <div style={{
        fontSize: 10, color: 'var(--text-secondary)',
        padding: '5px 8px',
        background: 'rgba(0,195,255,0.04)',
        borderRadius: 4,
        borderLeft: `2px solid rgba(${hexToRgb(agent.color)},0.4)`,
        marginBottom: 8,
        lineHeight: 1.5,
      }}>
        {agent.currentTask}
      </div>

      {/* Resource bars */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
        {[
          { label: 'CPU', value: agent.cpu, color: agent.cpu > 80 ? '#ff3b3b' : agent.cpu > 60 ? '#ff9500' : '#39ff6a' },
          { label: 'MEM', value: agent.memory, color: agent.memory > 80 ? '#ff3b3b' : '#00c3ff' },
        ].map(r => (
          <div key={r.label} style={{ flex: 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
              <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>{r.label}</span>
              <span style={{ fontSize: 9, color: r.color, fontFamily: 'var(--font-mono)' }}>{r.value}%</span>
            </div>
            <div style={{ height: 3, background: 'rgba(0,195,255,0.1)', borderRadius: 2, overflow: 'hidden' }}>
              <div style={{
                width: `${r.value}%`, height: '100%',
                background: r.color,
                borderRadius: 2,
                boxShadow: `0 0 4px ${r.color}60`,
                transition: 'width 0.5s ease',
              }} />
            </div>
          </div>
        ))}
      </div>

      {/* Metrics */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
        {[
          { label: '任务总量', value: agent.metrics.tasks },
          { label: '已完成', value: agent.metrics.processed },
          { label: '响应延迟', value: `${agent.metrics.latency}s`, warn: agent.metrics.latency > 10 },
          { label: '准确率', value: `${agent.metrics.accuracy}%` },
        ].map(m => (
          <div key={m.label} style={{
            padding: '4px 6px',
            background: 'rgba(0,195,255,0.03)',
            borderRadius: 3,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}>
            <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>{m.label}</span>
            <span style={{
              fontSize: 10, fontFamily: 'var(--font-num)', fontWeight: 600,
              color: m.warn ? '#ff3b3b' : agent.color,
            }}>
              {m.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Helper: hex to rgb
function hexToRgb(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `${r},${g},${b}`;
}

// ============================================================
// AGENT COMMUNICATION GRAPH (ECharts)
// ============================================================
function AgentCommunicationGraph({ selectedAgent }) {
  const nodes = AGENTS.map(a => ({
    id: a.id,
    name: a.name.replace(' Agent', ''),
    symbolSize: a.id === 'global' ? 28 : 20,
    itemStyle: {
      color: a.color,
      borderColor: a.color + '55',
      borderWidth: a.id === selectedAgent ? 3 : 2,
      shadowColor: a.id === selectedAgent ? a.color : 'transparent',
      shadowBlur: a.id === selectedAgent ? 18 : 0,
    },
    label: {
      show: true,
      color: a.color,
      fontSize: 10,
      fontFamily: 'PingFang SC, Microsoft YaHei, sans-serif',
    },
    value: a.metrics.processed,
  }));

  // Communication edges with animated flow
  const edges = [
    { source: 'global', target: 'signal', value: 8 },
    { source: 'global', target: 'traffic', value: 6 },
    { source: 'global', target: 'transit', value: 5 },
    { source: 'global', target: 'travel', value: 5 },
    { source: 'global', target: 'sim', value: 7 },
    { source: 'signal', target: 'traffic', value: 4 },
    { source: 'signal', target: 'sim', value: 5 },
    { source: 'traffic', target: 'sim', value: 4 },
    { source: 'transit', target: 'travel', value: 3 },
    { source: 'travel', target: 'signal', value: 2 },
  ].map(e => ({
    ...e,
    lineStyle: {
      width: e.value / 2,
      color: 'rgba(0,195,255,0.25)',
      curveness: 0.3,
      type: 'solid',
    },
    emphasis: {
      lineStyle: { color: '#00c3ff', width: 3 },
    },
  }));

  const option = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(12,26,48,0.95)',
      borderColor: 'rgba(0,195,255,0.4)',
      textStyle: { color: '#cde8fa', fontSize: 11 },
      formatter: (params) => {
        if (params.dataType === 'edge') {
          return `通信频率: ${params.value} msg/s`;
        }
        const agent = AGENTS.find(a => a.id === params.data.id);
        if (!agent) return params.data.name;
        return `${agent.name}<br/>状态: ${STATUS_CONFIG[agent.status].label}<br/>准确率: ${agent.metrics.accuracy}%`;
      },
    },
    series: [{
      type: 'graph',
      layout: 'circular',
      circular: { rotateLabel: true },
      roam: false,
      data: nodes,
      edges,
      emphasis: { focus: 'adjacency' },
      edgeSymbol: ['none', 'arrow'],
      edgeSymbolSize: 8,
    }],
  };

  return <ReactECharts option={option} style={{ height: '100%', width: '100%' }} />;
}

// ============================================================
// PERFORMANCE RADAR
// ============================================================
function AgentPerformanceRadar({ agent }) {
  if (!agent) return null;
  const option = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(12,26,48,0.95)',
      borderColor: 'rgba(0,195,255,0.4)',
      textStyle: { color: '#cde8fa', fontSize: 11 },
    },
    radar: {
      indicator: [
        { name: '准确率', max: 100 },
        { name: '响应速度', max: 100 },
        { name: '完成率', max: 100 },
        { name: '稳定性', max: 100 },
        { name: '协同性', max: 100 },
      ],
      center: ['50%', '55%'],
      radius: '65%',
      splitNumber: 4,
      axisName: { color: 'rgba(200,230,250,0.7)', fontSize: 10 },
      splitLine: { lineStyle: { color: 'rgba(0,195,255,0.1)' } },
      splitArea: { areaStyle: { color: ['rgba(0,195,255,0.02)', 'rgba(0,195,255,0.05)'] } },
      axisLine: { lineStyle: { color: 'rgba(0,195,255,0.2)' } },
    },
    series: [{
      type: 'radar',
      data: [{
        name: agent.name,
        value: [
          agent.metrics.accuracy,
          Math.round(100 - agent.metrics.latency * 6),
          Math.round((agent.metrics.processed / agent.metrics.tasks) * 100),
          Math.round(100 - agent.cpu * 0.3),
          Math.round(88 + Math.random() * 8),
        ],
        lineStyle: { color: agent.color, width: 2 },
        areaStyle: { color: agent.color + '22' },
        itemStyle: { color: agent.color },
      }],
    }],
  };
  return <ReactECharts option={option} style={{ height: '100%', width: '100%' }} />;
}

// ============================================================
// SIMULATION RESULTS BARS
// ============================================================
function SimResultBars() {
  const { indicators, before, after } = SIMULATION_RESULTS;
  const shortLabels = ['路网均速\n(km/h)', '拥堵比例\n(%)', '延误时间\n(min)', '通行效率\n(index)', '里程产出'];
  const improvePcts = before.map((v, i) => (((after[i] - v) / v) * 100).toFixed(1));

  return (
    <div style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      {before.map((v, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 70, fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.3 }}>
            {['路网均速', '拥堵比例', '延误时间', '通行效率', '里程产出'][i]}
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
              <span style={{ fontSize: 9, color: 'var(--text-muted)', width: 24 }}>前</span>
              <div style={{ flex: 1, height: 5, background: 'rgba(255,107,107,0.15)', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ width: `${(v / Math.max(...before, ...after)) * 100}%`, height: '100%', background: '#ff6b6b88', borderRadius: 3 }} />
              </div>
              <span style={{ fontSize: 9, color: '#ff6b6b', width: 28, textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{v}</span>
            </div>
            <div style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
              <span style={{ fontSize: 9, color: 'var(--text-muted)', width: 24 }}>后</span>
              <div style={{ flex: 1, height: 5, background: 'rgba(0,195,255,0.1)', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ width: `${(after[i] / Math.max(...before, ...after)) * 100}%`, height: '100%', background: '#00c3ff', borderRadius: 3, boxShadow: '0 0 4px #00c3ff' }} />
              </div>
              <span style={{ fontSize: 9, color: '#00c3ff', width: 28, textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{after[i]}</span>
            </div>
          </div>
          <div style={{
            fontSize: 10, fontWeight: 700, fontFamily: 'var(--font-num)',
            color: parseFloat(improvePcts[i]) > 0 ? '#39ff6a' : '#ff3b3b',
            width: 44, textAlign: 'right',
            flexShrink: 0,
          }}>
            {parseFloat(improvePcts[i]) > 0 ? '+' : ''}{improvePcts[i]}%
          </div>
        </div>
      ))}
    </div>
  );
}

// ============================================================
// CHAT INTERFACE
// ============================================================
const QUICK_PROMPTS = [
  '当前拥堵情况?',
  '30分钟流量预测',
  'PEMS数据集介绍',
  'Agent协同状态',
  '仿真评估结果',
  '模型准确率报告',
];

function ChatMessage({ msg }) {
  const isUser = msg.role === 'user';
  return (
    <div className="chat-message" style={{
      flexDirection: isUser ? 'row-reverse' : 'row',
      alignItems: 'flex-start',
    }}>
      {/* Avatar */}
      <div style={{
        width: 28, height: 28, borderRadius: 6,
        background: isUser ? 'rgba(0,195,255,0.15)' : 'rgba(57,255,106,0.12)',
        border: `1px solid ${isUser ? 'rgba(0,195,255,0.3)' : 'rgba(57,255,106,0.3)'}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 12, flexShrink: 0,
      }}>
        {isUser ? '👤' : '🤖'}
      </div>
      {/* Bubble */}
      <div className="chat-bubble" style={{
        background: isUser ? 'rgba(0,195,255,0.12)' : 'rgba(57,255,106,0.06)',
        border: `1px solid ${isUser ? 'rgba(0,195,255,0.3)' : 'rgba(57,255,106,0.2)'}`,
        maxWidth: '82%',
        whiteSpace: 'pre-wrap',
        lineHeight: 1.65,
      }}>
        {msg.content}
        {msg.typing && (
          <span style={{ opacity: 0.5 }}>
            <span style={{ animation: 'breathe 0.8s ease-in-out infinite' }}>▋</span>
          </span>
        )}
      </div>
    </div>
  );
}

function ChatInterface() {
  const [messages, setMessages] = useState([
    {
      id: 'init',
      role: 'assistant',
      content: '您好！我是城市路网智能决策系统的 AI 助手。\n\n我可以回答关于 PEMS 数据集、交通预测、拥堵分析、Agent 决策等问题。请在下方输入您的问题，或点击快捷提问按钮。',
    },
  ]);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = useCallback(async (text) => {
    if (!text.trim() || isThinking) return;
    const userMsg = { id: Date.now().toString(), role: 'user', content: text };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setIsThinking(true);

    // Thinking indicator
    const thinkId = `think-${Date.now()}`;
    setMessages(prev => [...prev, { id: thinkId, role: 'assistant', content: '正在分析...', typing: true }]);

    // Simulate AI processing delay
    await new Promise(r => setTimeout(r, 800 + Math.random() * 1200));

    const response = getAgentResponse(text);
    setMessages(prev => prev.filter(m => m.id !== thinkId).concat({
      id: `res-${Date.now()}`,
      role: 'assistant',
      content: response,
    }));
    setIsThinking(false);
  }, [isThinking]);

  return (
    <div className="chat-container" style={{ height: '100%' }}>
      {/* Quick prompts */}
      <div style={{
        padding: '8px 10px 4px',
        display: 'flex',
        gap: 4,
        flexWrap: 'wrap',
        borderBottom: '1px solid var(--border-subtle)',
        background: 'rgba(0,195,255,0.02)',
      }}>
        {QUICK_PROMPTS.map(p => (
          <button
            key={p}
            onClick={() => sendMessage(p)}
            disabled={isThinking}
            style={{
              padding: '3px 8px',
              fontSize: 10,
              background: 'rgba(0,195,255,0.07)',
              border: '1px solid rgba(0,195,255,0.2)',
              borderRadius: 12,
              color: 'var(--text-secondary)',
              cursor: isThinking ? 'not-allowed' : 'pointer',
              fontFamily: 'var(--font-sans)',
              transition: 'all 0.2s',
              opacity: isThinking ? 0.5 : 1,
            }}
            onMouseEnter={e => { if (!isThinking) e.target.style.color = '#00c3ff'; }}
            onMouseLeave={e => { e.target.style.color = 'var(--text-secondary)'; }}
          >
            {p}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="chat-messages" style={{ flex: 1 }}>
        {messages.map(msg => <ChatMessage key={msg.id} msg={msg} />)}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="chat-input-area">
        <input
          className="chat-input"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && !e.shiftKey && sendMessage(input)}
          placeholder="输入问题...（例如：当前拥堵情况如何？）"
          disabled={isThinking}
        />
        <button
          onClick={() => sendMessage(input)}
          disabled={!input.trim() || isThinking}
          style={{
            padding: '7px 14px',
            background: input.trim() && !isThinking ? 'rgba(0,195,255,0.2)' : 'rgba(0,195,255,0.06)',
            border: `1px solid ${input.trim() && !isThinking ? 'rgba(0,195,255,0.5)' : 'rgba(0,195,255,0.15)'}`,
            borderRadius: 4,
            color: input.trim() && !isThinking ? '#00c3ff' : 'var(--text-muted)',
            fontSize: 12,
            cursor: input.trim() && !isThinking ? 'pointer' : 'not-allowed',
            fontFamily: 'var(--font-sans)',
            fontWeight: 600,
            transition: 'all 0.2s',
            letterSpacing: '0.03em',
          }}
        >
          {isThinking ? '...' : '发送'}
        </button>
      </div>
    </div>
  );
}

// ============================================================
// LIVE LOG PANEL
// ============================================================
function LiveLogPanel() {
  const [logs, setLogs] = useState(() => generateSystemLogs(20));
  const scrollRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => {
      const newLog = generateSystemLogs(1)[0];
      newLog.id = `live-${Date.now()}`;
      newLog.time = new Date().toTimeString().slice(0, 8);
      setLogs(prev => [newLog, ...prev].slice(0, 30));
    }, 3500);
    return () => clearInterval(timer);
  }, []);

  const levelColors = { info: '#00c3ff', success: '#39ff6a', warn: '#ff9500', error: '#ff3b3b' };
  const levelBg = { info: 'rgba(0,195,255,0.05)', success: 'rgba(57,255,106,0.05)', warn: 'rgba(255,149,0,0.05)', error: 'rgba(255,59,59,0.05)' };

  return (
    <div ref={scrollRef} style={{
      height: '100%', overflow: 'auto', padding: '6px 8px',
      scrollbarWidth: 'thin',
      scrollbarColor: 'var(--border-primary) transparent',
    }}>
      {logs.map((log, i) => (
        <div key={log.id} style={{
          display: 'flex', gap: 6, padding: '3px 6px',
          marginBottom: 2, borderRadius: 3,
          background: i === 0 ? levelBg[log.level] : 'transparent',
          borderLeft: i < 3 ? `2px solid ${levelColors[log.level]}` : '2px solid transparent',
          animation: i === 0 ? 'slide-in-up 0.3s ease' : 'none',
          fontSize: 10.5, fontFamily: 'var(--font-mono)',
        }}>
          <span style={{ color: 'var(--text-muted)', flexShrink: 0, width: 68 }}>{log.time}</span>
          <span style={{
            color: levelColors[log.level], flexShrink: 0, width: 44,
            textAlign: 'center', fontWeight: 600,
          }}>
            {log.level.toUpperCase()}
          </span>
          <span style={{
            color: 'var(--text-secondary)', flex: 1,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {log.msg}
          </span>
        </div>
      ))}
    </div>
  );
}

// ============================================================
// MAIN AGENT SYSTEM PAGE
// ============================================================
export default function AgentSystem() {
  const [selectedAgent, setSelectedAgent] = useState('global');
  const [agents, setAgents] = useState(AGENTS);

  // Simulate dynamic agent metrics
  useEffect(() => {
    const timer = setInterval(() => {
      setAgents(prev => prev.map(a => ({
        ...a,
        cpu: Math.max(5, Math.min(99, a.cpu + (Math.random() - 0.5) * 10)),
        memory: Math.max(10, Math.min(95, a.memory + (Math.random() - 0.5) * 4)),
        metrics: {
          ...a.metrics,
          latency: parseFloat(Math.max(1.5, Math.min(12, a.metrics.latency + (Math.random() - 0.5) * 0.5)).toFixed(1)),
        },
      })));
    }, 2500);
    return () => clearInterval(timer);
  }, []);

  const selectedAgentData = agents.find(a => a.id === selectedAgent);

  return (
    <div style={{
      width: '100%',
      height: '100%',
      display: 'grid',
      gridTemplateColumns: '1fr 1fr',
      gridTemplateRows: '1fr 1fr',
      gap: 8,
      padding: '8px 10px',
      overflow: 'hidden',
      background: 'var(--bg-primary)',
    }}>

      {/* TOP LEFT: Agent Cards Grid */}
      <div className="panel" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div className="panel-header">
          <span className="panel-title">多智能体运行状态</span>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, fontSize: 10 }}>
            {Object.entries(STATUS_CONFIG).slice(0, 4).map(([k, v]) => (
              <span key={k} style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: v.color }} />
                <span style={{ color: 'var(--text-muted)' }}>
                  {agents.filter(a => a.status === k).length} {v.label}
                </span>
              </span>
            ))}
          </div>
        </div>
        <div style={{
          flex: 1, overflow: 'auto', padding: '6px 8px',
          display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6,
          alignContent: 'start',
        }}>
          {agents.map(agent => (
            <AgentCard
              key={agent.id}
              agent={agent}
              isSelected={selectedAgent === agent.id}
              onClick={setSelectedAgent}
            />
          ))}
        </div>
      </div>

      {/* TOP RIGHT: Agent Detail + Network Graph */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflow: 'hidden' }}>
        {/* Communication Graph */}
        <div className="panel" style={{ flex: 1, overflow: 'hidden' }}>
          <div className="panel-header">
            <span className="panel-title">Agent 协作通信图</span>
            {selectedAgentData && (
              <span style={{ marginLeft: 'auto', fontSize: 10, color: selectedAgentData.color }}>
                已选中: {selectedAgentData.name}
              </span>
            )}
          </div>
          <div style={{ flex: 1, height: 'calc(100% - 34px)' }}>
            <AgentCommunicationGraph selectedAgent={selectedAgent} />
          </div>
        </div>

        {/* Radar + Sim results side by side */}
        <div style={{ display: 'flex', gap: 8, height: 180, flexShrink: 0 }}>
          <div className="panel" style={{ flex: 1 }}>
            <div className="panel-header">
              <span className="panel-title">性能雷达</span>
              {selectedAgentData && (
                <span style={{ marginLeft: 'auto', fontSize: 10, color: selectedAgentData.color }}>
                  {selectedAgentData.icon} {selectedAgentData.name.split(' ')[0]}
                </span>
              )}
            </div>
            <div style={{ height: 146 }}>
              <AgentPerformanceRadar agent={selectedAgentData} />
            </div>
          </div>
          <div className="panel" style={{ flex: 1, overflow: 'hidden' }}>
            <div className="panel-header">
              <span className="panel-title">SUMO 仿真指标</span>
              <span style={{ marginLeft: 'auto', fontSize: 10, color: '#39ff6a', fontWeight: 600 }}>达标 ✓</span>
            </div>
            <div style={{ height: 146, overflow: 'hidden' }}>
              <SimResultBars />
            </div>
          </div>
        </div>
      </div>

      {/* BOTTOM LEFT: Live Log */}
      <div className="panel" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div className="panel-header">
          <span className="panel-title">系统实时日志流</span>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{
              width: 7, height: 7, borderRadius: '50%',
              background: '#39ff6a',
              boxShadow: '0 0 6px rgba(57,255,106,0.8)',
              animation: 'breathe 1.5s ease-in-out infinite',
            }} />
            <span style={{ fontSize: 10, color: '#39ff6a' }}>实时推流</span>
          </div>
        </div>
        <div style={{ flex: 1, overflow: 'hidden' }}>
          <LiveLogPanel />
        </div>
      </div>

      {/* BOTTOM RIGHT: Chat Interface */}
      <div className="panel" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div className="panel-header">
          <span className="panel-title">智能问答系统</span>
          <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--text-muted)' }}>
            基于 PEMS 数据分析 · STGNN 模型
          </span>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#39ff6a', animation: 'breathe 2s ease-in-out infinite' }} />
            <span style={{ fontSize: 10, color: '#39ff6a' }}>在线</span>
          </div>
        </div>
        <div style={{ flex: 1, overflow: 'hidden' }}>
          <ChatInterface />
        </div>
      </div>
    </div>
  );
}
