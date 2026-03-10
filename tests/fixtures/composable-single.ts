export function useTable(props: TableProps, emit: EmitFn) {
  const data = ref([]);
  const headers = ref([]);
  const loading = ref(false);
  return {
    data,
    headers,
    loading,
  };
}
