import { useState, useEffect } from 'react';
import { useGetOne, useDataProvider } from 'ra-core';

// Loads a record and returns a save(field, value) that persists via the DataProvider and
// optimistically updates local state. Backend-agnostic (whatever dataProvider points at).
export function useEditableRecord(resource, id) {
  const dp = useDataProvider();
  const { data, isPending, error } = useGetOne(resource, { id });
  const [record, setRecord] = useState(null);
  useEffect(() => { if (data) setRecord(data); }, [data]);

  const save = async (field, value) => {
    const prev = record;
    setRecord((r) => ({ ...r, [field]: value }));
    try {
      const { data: updated } = await dp.update(resource, { id, data: { [field]: value }, previousData: prev });
      setRecord(updated);
      return updated;
    } catch (e) {
      setRecord(prev); // revert
      throw e;
    }
  };
  return { record, isPending: isPending && !record, error, save };
}
