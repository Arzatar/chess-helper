// WebSocket client that talks to the local server controlling Stockfish.
export class EngineClient {
  constructor() {
    this.queue = [];
    this.handlers = new Map();
    this.nextId = 1;
    this.liveId = null; // analysis or game review in progress (only one at a time)
    this.onStatus = null;
    this.connect();
  }

  connect() {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.queue.splice(0).forEach(m => ws.send(m));
      this.onStatus?.(true);
    };
    ws.onclose = () => {
      this.onStatus?.(false);
      setTimeout(() => this.connect(), 1500);
    };
    ws.onmessage = e => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'resources') return this.onResources?.(msg);
      this.handlers.get(msg.id)?.(msg);
    };
  }

  send(msg) {
    const s = JSON.stringify(msg);
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(s);
    else this.queue.push(s);
  }

  takeLive(handler) {
    if (this.liveId) this.handlers.delete(this.liveId);
    const id = this.nextId++;
    this.liveId = id;
    this.handlers.set(id, handler);
    return id;
  }

  /** Live analysis. depth = null for infinite. */
  analyze(fen, { multipv = 1, depth = null } = {}, onInfo, onBest) {
    const id = this.takeLive(msg => {
      if (msg.type === 'info') onInfo?.(msg.info);
      else if (msg.type === 'bestmove') {
        this.handlers.delete(id);
        if (this.liveId === id) this.liveId = null;
        onBest?.(msg.move);
      }
    });
    this.send({ type: 'analyze', id, fen, multipv, depth });
    return id;
  }

  /** Game review: evaluates each FEN in the list. */
  review(fens, depth, onResult, onDone) {
    const id = this.takeLive(msg => {
      if (msg.type === 'review') onResult(msg);
      else if (msg.type === 'reviewDone') {
        this.handlers.delete(id);
        if (this.liveId === id) this.liveId = null;
        onDone();
      }
    });
    this.send({ type: 'review', id, fens, depth });
    return id;
  }

  stop() {
    if (this.liveId) {
      this.handlers.delete(this.liveId);
      this.liveId = null;
    }
    this.send({ type: 'stop' });
  }

  botMove(fen, elo) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.handlers.set(id, msg => {
        this.handlers.delete(id);
        // Server errors carry a code (shown with t(`server.${code}`)) and a detail for the log
        if (msg.type === 'error') reject(Object.assign(new Error(msg.detail || msg.error), { code: msg.error }));
        else resolve(msg.move);
      });
      this.send({ type: 'botmove', id, fen, elo });
    });
  }

  newGame() {
    this.send({ type: 'newgame' });
  }

  setMaxCpu(share) {
    this.send({ type: 'config', maxCpu: share });
  }
}
