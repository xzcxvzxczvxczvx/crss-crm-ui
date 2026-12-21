const STATUS_COLOR = {
  new: 'blue',
  contacted: 'orange',
  qualified: 'green',
  won: 'green',
  lost: 'red',
  dead: 'red',
  nurture: 'gray',
  booked: 'green',
};

export function StatusTag({ value }) {
  if (!value) return <span className="t-field-value empty">—</span>;
  const color = STATUS_COLOR[String(value).toLowerCase()] || 'gray';
  return <span className={`t-tag ${color}`}>{value}</span>;
}
