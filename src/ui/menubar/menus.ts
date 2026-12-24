/**
 * Menu contents [UI-02]. Strings are action IDs; "-" is a separator; "#Title" a section heading;
 * "@recent" the recent files [FILE-06].
 */

export interface MenuDef {
  label: string;
  items: string[];
}

export const MENUS: MenuDef[] = [
  {
    label: "File",
    items: [
      "file.new",
      "file.open",
      "@recent",
      "-",
      "file.save",
      "file.saveAs",
      "-",
      "file.print",
      "file.exportOutlineSvg",
      "file.exportOutlineDxf",
      "file.savePng",
      "-",
      "file.settings",
    ],
  },
  {
    label: "Edit",
    items: [
      "edit.undo",
      "edit.redo",
      "-",
      "edit.cut",
      "edit.copy",
      "edit.paste",
      "edit.pasteAtCursor",
      "edit.duplicate",
      "edit.delete",
      "-",
      "edit.sketchMode",
      "-",
      "edit.selectAll",
      "-",
      "edit.preferences",
    ],
  },
  {
    label: "View",
    items: [
      "#Standard views",
      "view.front",
      "view.back",
      "view.left",
      "view.right",
      "view.top",
      "view.bottom",
      "view.iso",
      "-",
      "view.fit",
      "view.fitSelection",
      "#Layout",
      "view.layout.single",
      "view.layout.side",
      "view.layout.quad",
      "#Show",
      "view.dimensions",
      "view.grain",
      "view.restoreDims",
      "view.xray",
      "view.hiddenLine",
      "view.explode",
      "view.textures",
      "view.jointHighlight",
      "-",
      "view.panel.parts",
      "view.panel.properties",
      "view.panel.problems",
    ],
  },
  {
    label: "Insert",
    items: [
      "#Parts",
      "create.board",
      "create.panel",
      "create.cylinder",
      "create.solid",
      "#Joinery and shaping",
      "tool.joint",
      "tool.shape",
      "#Annotation",
      "tool.dimension",
    ],
  },
  {
    label: "Tools",
    items: [
      "tool.measure",
      "tool.origin",
      "tools.resetOrigin",
      "-",
      "tools.cutList",
      "tools.roughList",
      "tools.drawings",
      "tools.palettes",
      "tools.checkModel",
    ],
  },
  { label: "Help", items: ["help.shortcuts", "-", "help.about"] },
];
