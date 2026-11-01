import type { Project } from './domain';
import { applySceneShotAssignments, type ProductionData } from './production';

/** Assignment IDs are stable when moving between days; carry rich text with them. */
export function withProductionData(project:Project,next:ProductionData):Project {
  next=applySceneShotAssignments(project,next);
  if(!project.textFormats)return {...project,production:next};
  const destination=new Map<string,string>();
  for(const day of next.days){for(const row of day.scenes)destination.set(row.blockId,day.id);for(const row of day.shots??[])destination.set(row.shotId,day.id);}
  for(const row of next.unassignedScenes??[])destination.set(row.blockId,'backlog');
  for(const row of next.unassignedShots??[])destination.set(row.shotId,'backlog');
  const changes:{from:string;to:string}[]=[];
  for(const day of [...(project.production?.days??[]),{id:'backlog',scenes:project.production?.unassignedScenes??[],shots:project.production?.unassignedShots??[]}])for(const id of [...day.scenes.map(row=>row.blockId),...(day.shots??[]).map(row=>row.shotId)]){
    const to=destination.get(id);if(to&&to!==day.id)changes.push({from:`production:${day.id}:${id}:`,to:`production:${to}:${id}:`});
  }
  if(!changes.length)return {...project,production:next};
  const textFormats={...project.textFormats};
  for(const [key,runs] of Object.entries(project.textFormats)){
    const change=changes.find(change=>key.startsWith(change.from));
    if(change){delete textFormats[key];textFormats[change.to+key.slice(change.from.length)]=runs;}
  }
  return {...project,production:next,textFormats};
}
