// Public read links expose only explicit sections; unknown/future fields are private by default.
export const SHARE_SCOPES = ['script', 'development', 'director', 'schedule', 'production', 'shooting', 'budget', 'notes', 'tasks', 'statistics'];
const problem = (status, message) => Object.assign(new Error(message), { status });
const pick = (value, fields) => Object.fromEntries(fields.filter(key => value?.[key] !== undefined).map(key => [key, structuredClone(value[key])]));

export function linkOptions(data) {
  const result = {};
  if (data.name !== undefined) {
    if (typeof data.name !== 'string' || data.name.trim().length > 100) throw problem(400, 'Название ссылки должно быть длиной до 100 символов.');
    result.name = data.name.trim();
  }
  if (data.scopes !== undefined) {
    if (data.permission !== 'view' || !Array.isArray(data.scopes) || !data.scopes.length
      || !data.scopes.every(scope => SHARE_SCOPES.includes(scope))) throw problem(400, 'Выберите разделы для ссылки на просмотр.');
    result.scopes = [...new Set(data.scopes)];
  }
  return result;
}

export function projectForAccess(project, scopes) {
  if (!scopes) return project;
  const has = scope => scopes.includes(scope);
  const result = pick(project, ['id', 'title', 'updatedAt', 'strictFormatting', 'scriptAlignment', 'screenplayView']);
  if (has('script') && project.screenplayExport) result.screenplayExport = structuredClone(project.screenplayExport);
  result.blocks = has('script') ? structuredClone(project.blocks) : project.blocks.flatMap(block => {
    if (block.type === 'scene' && ['development', 'director', 'schedule', 'production', 'shooting', 'budget'].some(has)) return [pick(block, ['id', 'type', 'text'])];
    // Cast discovery is a schedule/budget dependency; speaker names carry no dialogue text.
    if (['schedule', 'production', 'budget'].some(has) && ['character', 'participants'].includes(block.type)) return [pick(block, ['id', 'type', 'text'])];
    if (has('director') && ['character', 'dialogue', 'parenthetical', 'lyrics'].includes(block.type)) return [pick(block, ['id', 'type', 'text', 'runs'])];
    if (has('director') && block.type === 'action') return [{ id: block.id, type: 'action', text: '' }];
    return [];
  });
  // A valid, empty screenplay placeholder carries no hidden source identifier.
  if (!result.blocks.length) result.blocks = [{ id: 'shared-empty', type: 'action', text: '' }];
  result.comments = has('script') ? structuredClone(project.comments) : [];
  // Historical copies are deliberately excluded from section-limited links.
  result.versions = [];
  result.characters = has('development') ? structuredClone(project.characters) : has('script') || has('director')
    ? project.characters.map(character => ({ ...pick(character, ['id', 'name']), description: '' })) : [];
  if (project.development) {
    if (has('development')) result.development = structuredClone(project.development);
    else if (has('script')) result.development = { ...pick(project.development, ['titlePage', 'settings', 'suggestions']),
      logline: '', synopsis: '', locations: [], documents: [], sceneCards: {} };
  }
  if (has('director') && project.director) result.director = structuredClone(project.director);
  else if (project.director && (has('schedule') || has('budget'))) {
    // Shot-only shifts still need scene membership to calculate cast and scene resources.
    // Do not expose descriptions, source snapshots, dialogue cells or storyboards.
    const scheduled = new Set((project.production?.days || []).flatMap(day => (day.shots || []).map(shot => shot.shotId)));
    result.director = { columns: [], ignoredSourceBlockIds: [], shots: project.director.shots
      .filter(shot => scheduled.has(shot.id)).map(shot => ({
        id: shot.id, sceneId: shot.sceneId, description: '', framing: '', camera: '', movement: '', sound: '',
        duration: 0, storyboards: [], cells: {},
      })) };
  }
  if (project.planning && (has('notes') || has('tasks'))) result.planning = {
    notes: has('notes') ? structuredClone(project.planning.notes) : [],
    tasks: has('tasks') ? structuredClone(project.planning.tasks) : [],
  };
  if (project.production && ['schedule', 'production', 'budget'].some(has)) {
    const source = project.production;
    const personnel = has('production') || has('schedule');
    const rates = row => has('budget') ? row : { ...row, rate: 0 };
    result.production = {
      ...(has('schedule') ? { customFields: structuredClone(source.customFields || []), unassignedScenes: structuredClone(source.unassignedScenes || []), unassignedShots: structuredClone(source.unassignedShots || []) } : {}),
      days: has('schedule') ? structuredClone(source.days) : has('budget') ? source.days.map(day => ({
        ...pick(day, ['id', 'date', 'start', 'end', 'equipment', 'equipmentMode', 'locationRentals', 'locationRentalsMode', 'lunch']),
        location: '', address: '', notes: '', callOverrides: {}, callNotes: '',
        scenes: day.scenes.map(scene => ({ ...pick(scene, ['blockId', 'start', 'end']), sourceTitle: '', sourceSignature: '', notes: '' })),
        shots: (day.shots || []).map(shot => ({ ...pick(shot, ['shotId', 'start', 'end']), sourceDescription: '', sourceSignature: '', notes: '' })),
        ...(day.lunch ? { lunch: { ...pick(day.lunch, ['start', 'end']), notes: '' } } : {}),
      })) : [],
      roster: source.roster.map(row => rates(personnel ? structuredClone(row) : { ...pick(row, ['id', 'character', 'actor', 'rate']), contact: '', call: '' })),
      crew: source.crew.map(row => rates(personnel ? structuredClone(row) : { ...pick(row, ['id', 'role', 'name', 'rate']), contact: '', call: '' })),
      equipment: source.equipment.map(row => rates(pick(row, ['id', 'name', 'quantity', 'rate']))),
      locations: (source.locations || []).map(row => rates(personnel ? structuredClone(row) : { ...pick(row, ['id', 'name', 'rate']), address: '' })),
      sceneResources: structuredClone(source.sceneResources || []),
      resourceBookings: (source.resourceBookings || []).map(row => has('production') ? structuredClone(row) : { ...pick(row, ['id', 'resourceType', 'resourceId', 'quantity', 'startDate', 'endDate', 'status']), resourceName: '', supplier: '', contact: '', pickup: '', currentLocation: '', responsible: '', returnedDate: '', notes: '' }),
      budgetItems: has('budget') ? structuredClone(source.budgetItems || []) : [],
      actualExpenses: has('budget') ? structuredClone(source.actualExpenses || []) : [],
    };
  }
  if (has('shooting')) {
    if (project.shooting) result.shooting = structuredClone(project.shooting);
    if (!has('director') && project.director) result.director = {
      shots: project.director.shots.map(shot => ({ ...pick(shot, ['id', 'sceneId', 'description', 'duration']), framing: '', camera: '', movement: '', sound: '', cells: {}, storyboards: [] })),
      columns: [], ignoredSourceBlockIds: [],
    };
    if (!has('schedule') && project.production) {
      result.production ||= { days: [], roster: [], crew: [], equipment: [], locations: [], sceneResources: [], budgetItems: [], actualExpenses: [] };
      const authorizedDays = new Map(result.production.days.map(day => [day.id, day]));
      result.production.days = project.production.days.map(day => ({ ...authorizedDays.get(day.id), ...pick(day, ['id', 'date', 'start', 'end']), location: '', address: '', notes: '', callNotes: '', callOverrides: {},
        scenes: day.scenes.map(scene => ({ ...pick(scene, ['blockId', 'start', 'end']), sourceTitle: '', sourceSignature: '', notes: '' })),
        shots: (day.shots || []).map(shot => ({ ...pick(shot, ['shotId', 'start', 'end']), sourceDescription: '', sourceSignature: '', notes: '' })),
      }));
    }
  }
  return result;
}

const tabs = new Set(['resources', 'rentals', 'home', 'projects', 'script', 'characters', 'versions', 'stats', 'statistics', 'schedule', 'calls', 'director', 'budget', 'notes', 'tasks', 'sharing', 'account', 'development', 'title', 'logline', 'synopsis', 'cards', 'locations', 'documents', 'settings', 'tools', 'production', 'shooting', 'footage', 'editing', 'progress']);
export function tabAllowed(tab, scopes) {
  if (!tabs.has(tab)) return false;
  if (!scopes) return true;
  const scope = ({ footage: 'shooting', editing: 'shooting', progress: 'shooting', stats: 'statistics', calls: 'schedule', resources: 'production', rentals: 'production', characters: 'development', title: 'development', logline: 'development', synopsis: 'development', cards: 'development', locations: 'development', documents: 'development' })[tab] || tab;
  return scopes.includes(scope);
}

function presenceBlocks(project, scopes) {
  if (!scopes || scopes.includes('script')) return project.blocks;
  const has = scope => scopes.includes(scope);
  return project.blocks.filter(block => block.type === 'scene' && ['development', 'director', 'schedule', 'production', 'budget'].some(has)
    || ['character', 'participants'].includes(block.type) && ['schedule', 'production', 'budget'].some(has)
    || ['character', 'dialogue', 'parenthetical', 'lyrics', 'action'].includes(block.type) && has('director'))
    .map(block => block.type === 'action' ? { id: block.id, text: '' } : block);
}

export function createPresence() {
  const rooms = new Map();
  const ttl = 20000;
  const clean = roomId => {
    const room = rooms.get(roomId);
    if (!room) return new Map();
    for (const [key, entry] of room) if (Date.now() - entry.updatedAt > ttl) room.delete(key);
    if (!room.size) rooms.delete(roomId);
    return room;
  };
  // Expired tabs must also leave memory when nobody polls their room again.
  setInterval(() => { for (const roomId of rooms.keys()) clean(roomId); }, ttl).unref();
  // Sessions belonging to revoked links/accounts disappear on every read, not only after TTL.
  const authorized = (entry, room) => entry.credential === room.ownerHash
    || room.links.some(link => link.linkId === entry.credential)
    || entry.credential === room.ownerAccountId
    || (room.members || []).some(member => member.accountId === entry.credential);
  return {
    list(room, scopes) {
      const blocks = new Map(presenceBlocks(room.project, scopes).map(block => [block.id, block]));
      return [...clean(room.roomId).values()].filter(entry => authorized(entry, room) && tabAllowed(entry.tab, scopes)).map(entry => {
        const { credential, ...peer } = entry;
        const block = blocks.get(peer.blockId);
        if (!block) { delete peer.blockId; delete peer.from; delete peer.to; }
        else { peer.from = Math.min(peer.from, block.text.length); peer.to = Math.min(peer.to, block.text.length); }
        return peer;
      });
    },
    update(room, access, account, data) {
      if (!data || typeof data.sessionId !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(data.sessionId) || !tabAllowed(data.tab, access.scopes)) throw problem(400, 'Некорректная позиция участника.');
      const entries = clean(room.roomId);
      if (!entries.has(data.sessionId) && entries.size >= 256) throw problem(429, 'Слишком много активных участников.');
      const previous = entries.get(data.sessionId);
      if (previous && previous.credential !== access.credential) throw problem(409, 'Идентификатор сессии уже используется.');
      const name = account?.name || (typeof data.name === 'string' ? data.name.trim().slice(0, 120) : '') || 'Гость';
      const entry = { sessionId: data.sessionId, name, color: /^#[0-9a-f]{6}$/i.test(data.color || '') ? data.color : '#49c5d6', tab: data.tab, updatedAt: Date.now(), credential: access.credential };
      if (data.blockId !== undefined) {
        const block = presenceBlocks(room.project, access.scopes).find(block => block.id === data.blockId);
        if (!block || !Number.isSafeInteger(data.from) || !Number.isSafeInteger(data.to) || data.from < 0 || data.to < data.from) throw problem(400, 'Некорректная позиция в тексте.');
        // A heartbeat can precede saving the typed text. Keep its position within the current revision.
        Object.assign(entry, { blockId: block.id, from: Math.min(data.from, block.text.length), to: Math.min(data.to, block.text.length) });
      }
      entries.set(entry.sessionId, entry);
      rooms.set(room.roomId, entries);
    },
    remove(roomId, sessionId, access) {
      const entries = clean(roomId);
      if (entries.get(sessionId)?.credential === access.credential) entries.delete(sessionId);
    },
  };
}
