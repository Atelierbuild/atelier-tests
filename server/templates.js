// Starter layouts for a dossier canvas, chosen on the initiation screen.
// Node types: card (titled process block), note (rich note), image (image drop zone),
// sticky (short idea), frame (grouping box), checklist, link (deliverable link card).

let seq = 0;
const nid = () => 'n' + Date.now().toString(36) + (seq++).toString(36);

function chain(nodes) {
  const edges = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    edges.push({ id: 'e' + nodes[i].id + nodes[i + 1].id, from: nodes[i].id, to: nodes[i + 1].id });
  }
  return edges;
}

const TEMPLATES = {
  blank: {
    label: 'Blank canvas',
    build: () => ({ nodes: [], edges: [] }),
  },
  workflow: {
    label: 'Create workflow timeline',
    build: () => {
      const nodes = [1, 2, 3, 4].map((n, i) => ({
        id: nid(),
        type: 'card',
        x: 80 + i * 240,
        y: 120 + (i % 2) * 90,
        w: 200,
        h: 140,
        title: `Process ${n}`,
        body: '',
        placeholder: 'Describe this step, e.g. “Lock the script draft”',
      }));
      return { nodes, edges: chain(nodes) };
    },
  },
  storm: {
    label: 'Storm concepts',
    build: () => {
      const center = { id: nid(), type: 'card', x: 380, y: 220, w: 220, h: 120, title: 'Core idea', body: '', placeholder: 'What is this task really about?' };
      const colors = ['#fde68a', '#fbcfe8', '#bfdbfe', '#bbf7d0', '#ddd6fe'];
      const spots = [
        [120, 60], [640, 60], [80, 380], [680, 380], [380, 460],
      ];
      const stickies = spots.map(([x, y], i) => ({
        id: nid(), type: 'sticky', x, y, w: 170, h: 120, color: colors[i], body: '', placeholder: 'Idea…',
      }));
      return {
        nodes: [center, ...stickies],
        edges: stickies.map((s) => ({ id: 'e' + center.id + s.id, from: center.id, to: s.id })),
      };
    },
  },
  moodboard: {
    label: 'Create a moodboard',
    build: () => {
      const labels = ['Setting', 'Characters', 'Costume', 'Lighting', 'Colour', 'Story'];
      const frame = { id: nid(), type: 'frame', x: 60, y: 60, w: 760, h: 470, title: 'Mood board' };
      const imgs = labels.map((label, i) => ({
        id: nid(), type: 'image', x: 90 + (i % 3) * 240, y: 110 + Math.floor(i / 3) * 210, w: 220, h: 180, title: label, url: '',
      }));
      return { nodes: [frame, ...imgs], edges: [] };
    },
  },
  joint: {
    label: 'Joint workflows',
    build: () => {
      const a = ['Brief', 'Draft', 'Review'].map((t, i) => ({
        id: nid(), type: 'card', x: 80 + i * 240, y: 90, w: 200, h: 120, title: `Writer · ${t}`, body: '', placeholder: 'Owner’s notes',
      }));
      const b = ['Brief', 'Draft', 'Review'].map((t, i) => ({
        id: nid(), type: 'card', x: 80 + i * 240, y: 330, w: 200, h: 120, title: `Designer · ${t}`, body: '', placeholder: 'Owner’s notes',
      }));
      const merge = { id: nid(), type: 'card', x: 820, y: 210, w: 200, h: 120, title: 'Combined hand-off', body: '', placeholder: 'What ships together?' };
      return {
        nodes: [...a, ...b, merge],
        edges: [...chain(a), ...chain(b), { id: 'ea', from: a[2].id, to: merge.id }, { id: 'eb', from: b[2].id, to: merge.id }],
      };
    },
  },
  deliverables: {
    label: 'Deliverables',
    build: () => ({
      nodes: [
        {
          id: nid(), type: 'checklist', x: 120, y: 100, w: 320, h: 260, title: 'Deliverables',
          items: [
            { text: 'First draft', done: false },
            { text: 'Team review', done: false },
            { text: 'Final export', done: false },
          ],
        },
        { id: nid(), type: 'link', x: 500, y: 100, w: 320, h: 120, title: '', url: '' },
        { id: nid(), type: 'note', x: 500, y: 260, w: 320, h: 160, body: '', placeholder: 'Delivery notes, specs and formats…' },
      ],
      edges: [],
    }),
  },
};

function buildTemplate(key) {
  const t = TEMPLATES[key] || TEMPLATES.blank;
  const { nodes, edges } = t.build();
  return { nodes, edges, view: { x: 0, y: 0, zoom: 1 } };
}

module.exports = { TEMPLATES, buildTemplate };
