import type { Project } from './domain';
import { emptyProduction, initializeProductionEquipment, productionScenes, productionShots, type ProductionData, type ScheduledScene, type ScheduledShot } from './production';

export type BoardItem = { kind:'scene'|'shot'; id:string };
/** Move the existing assignment object, keeping its time, notes and custom values. */
export function placeBoardItem(project:Project,item:BoardItem,dayId:string,beforeId?:string):ProductionData {
  const data=initializeProductionEquipment(project.production??emptyProduction());
  if(!data.days.some(day=>day.id===dayId)||item.id===beforeId)return data;
  if(item.kind==='scene') {
    let ref=[...data.days.flatMap(day=>day.scenes),...(data.unassignedScenes??[])].find(row=>row.blockId===item.id);
    if(!ref){const scene=productionScenes(project).find(row=>row.blockId===item.id);if(!scene)return data;ref={blockId:scene.blockId,sourceTitle:scene.title,sourceSignature:scene.signature,start:'',end:'',notes:''};}
    const assignment=ref;
    return {...data,unassignedScenes:(data.unassignedScenes??[]).filter(row=>row.blockId!==item.id),days:data.days.map(day=>{const rows=day.scenes.filter(row=>row.blockId!==item.id);if(day.id===dayId){const index=beforeId?rows.findIndex(row=>row.blockId===beforeId):-1;rows.splice(index<0?rows.length:index,0,assignment);}return {...day,scenes:rows};})};
  }
  let ref=[...data.days.flatMap(day=>day.shots??[]),...(data.unassignedShots??[])].find(row=>row.shotId===item.id);
  if(!ref){const shot=productionShots(project).find(row=>row.shotId===item.id);if(!shot)return data;ref={shotId:shot.shotId,sourceDescription:shot.description,sourceSignature:shot.sourceSignature,start:'',end:'',notes:''};}
  const previousDay=data.days.find(day=>day.shots?.some(row=>row.shotId===item.id));
  const assignment=previousDay?.id===dayId?ref:{...ref,sceneAssignmentId:undefined};
  return {...data,unassignedShots:(data.unassignedShots??[]).filter(row=>row.shotId!==item.id),days:data.days.map(day=>{const rows=(day.shots??[]).filter(row=>row.shotId!==item.id);if(day.id===dayId){const index=beforeId?rows.findIndex(row=>row.shotId===beforeId):-1;rows.splice(index<0?rows.length:index,0,assignment);}return {...day,shots:rows};})};
}
export function patchBoardItem(data:ProductionData,item:BoardItem,values:Partial<ScheduledScene&ScheduledShot>):ProductionData {
  return {...data,unassignedScenes:(data.unassignedScenes??[]).map(row=>item.kind==='scene'&&row.blockId===item.id?{...row,...values}:row),unassignedShots:(data.unassignedShots??[]).map(row=>item.kind==='shot'&&row.shotId===item.id?{...row,...values}:row),days:data.days.map(day=>item.kind==='scene'?{...day,scenes:day.scenes.map(row=>row.blockId===item.id?{...row,...values}:row)}:{...day,shots:day.shots?.map(row=>row.shotId===item.id?{...row,...values}:row)})};
}
export function moveBoardDay(data:ProductionData,id:string,to:number):ProductionData {
  const from=data.days.findIndex(day=>day.id===id);if(from<0)return data;
  const days=[...data.days];const [day]=days.splice(from,1);days.splice(Math.max(0,Math.min(to,days.length)),0,day);return {...data,days};
}

/** Unassign without discarding schedule-specific fields or timing. */
export function unplaceBoardItem(data:ProductionData,item:BoardItem):ProductionData {
  if(item.kind==='scene') {
    const ref=data.days.flatMap(day=>day.scenes).find(row=>row.blockId===item.id);
    if(!ref)return data;
    return {...data,unassignedScenes:[...(data.unassignedScenes??[]).filter(row=>row.blockId!==item.id),ref],days:data.days.map(day=>({...day,scenes:day.scenes.filter(row=>row.blockId!==item.id)}))};
  }
  const ref=data.days.flatMap(day=>day.shots??[]).find(row=>row.shotId===item.id);
  if(!ref)return data;
  return {...data,unassignedShots:[...(data.unassignedShots??[]).filter(row=>row.shotId!==item.id),{...ref,sceneAssignmentId:undefined}],days:data.days.map(day=>({...day,shots:(day.shots??[]).filter(row=>row.shotId!==item.id)}))};
}
