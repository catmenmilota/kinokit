import { useState } from 'react';
import type { ProductionCustomField, ProductionData } from './production';
import { addProductionField, removeProductionField, PRODUCTION_FIELD_TARGETS } from './productionFields';

export default function ProductionFieldsEditor({data,onChange}:{data:ProductionData;onChange:(data:ProductionData)=>void}) {
  const [name,setName]=useState('');
  const [target,setTarget]=useState<ProductionCustomField['target']>('scene');
  const add=()=>{if(name.trim()){onChange(addProductionField(data,name,target));setName('');}};
  return <section className="production-fields-editor" aria-label="Свои поля КПП">
    <h3>Свои поля КПП</h3><p>Поля смены — в карточке дня, поля сцены и кадра — дополнительные столбцы таблиц. Они общие для всех смен и включаются в Word и PDF.</p>
    {(data.customFields??[]).map(field=><div className="production-field-row" key={field.id}>
      <span>{PRODUCTION_FIELD_TARGETS[field.target]}</span><input aria-label={`Название поля ${field.name}`} value={field.name} onChange={event=>onChange({...data,customFields:data.customFields?.map(row=>row.id===field.id?{...row,name:event.target.value}:row)})}/>
      <button className="outline-button" onClick={()=>{if(window.confirm(`Удалить поле «${field.name}» и его значения во всех сменах?`))onChange(removeProductionField(data,field.id));}}>Удалить</button>
    </div>)}
    <div className="production-field-row"><label>Куда добавить<select value={target} onChange={event=>setTarget(event.target.value as ProductionCustomField['target'])}>{Object.entries(PRODUCTION_FIELD_TARGETS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label>Название поля<input value={name} placeholder="Например: Реквизит" onChange={event=>setName(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();add();}}}/></label><button className="outline-button" disabled={!name.trim()} onClick={add}>＋ Добавить поле</button></div>
  </section>;
}
