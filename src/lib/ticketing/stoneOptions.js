// Dropdown options for a ticket's diamond and gemstone rows, taken only from OrnaVerse: its raw stone items
// (Services/Master/AllItems/List with base_item_id 13) each carry their item group (Diamond / Color Stone), shape_id,
// quality_id, stone_color_id and, for colour stones, the gemstone as sub_type_name. A diamond row offers the shapes,
// colours and clarities OrnaVerse's Diamond items use; a gemstone row the gemstones, shapes, colours and qualities its
// Color Stone items use. Ids are turned into names with the attribute lists (shape 19, quality 20, colour 23).
// Disabled items and OrnaVerse's "NA" placeholder (id 0 / "NA") are left out.

const isRealName = (name) => {
  const text = String(name ?? '').trim();
  return text !== '' && text.toUpperCase() !== 'NA';
};

const sortedNames = (values) => [...new Set(values.filter(isRealName).map((v) => String(v).trim()))]
  .sort((a, b) => a.localeCompare(b));

/**
 * @param {object[]} items  OrnaVerse stone items (AllItems/List rows)
 * @param {{ shapes: Map<number,string>, qualities: Map<number,string>, colors: Map<number,string> }} names
 * @param {{ diamondGroupId: number, gemstoneGroupId: number }} groups
 */
export function stoneOptionsFrom(items, names, { diamondGroupId, gemstoneGroupId }) {
  const active = (items ?? []).filter((item) => !item.is_disabled);
  const optionsFor = (groupId) => {
    const group = active.filter((item) => item.item_group_id === groupId);
    return {
      types: sortedNames(group.map((item) => item.sub_type_name)),
      shapes: sortedNames(group.map((item) => names.shapes.get(item.shape_id))),
      colors: sortedNames(group.map((item) => names.colors.get(item.stone_color_id))),
      clarities: sortedNames(group.map((item) => names.qualities.get(item.quality_id))),
    };
  };
  const diamond = optionsFor(diamondGroupId);
  return {
    diamond: { shapes: diamond.shapes, colors: diamond.colors, clarities: diamond.clarities },
    gemstone: optionsFor(gemstoneGroupId),
  };
}
