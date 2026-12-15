/*
	Offline Tierlist Maker
	Copyright (C) 2022  silverweed

 Everyone is permitted to copy and distribute verbatim or modified
 copies of this license document, and changing it is allowed as long
 as the name is changed.

            DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE
   TERMS AND CONDITIONS FOR COPYING, DISTRIBUTION AND MODIFICATION

  0. You just DO WHAT THE FUCK YOU WANT TO.
*/

"use strict";

import trashBinOpenIcon from "@images/trash_bin_open.png";
import trashBin from "@images/trash_bin.png";

const MAX_NAME_LEN = 200;
const DEFAULT_TIERS = ["S", "A", "B", "C", "D", "E", "F"];
const TIER_COLORS = [
  // from S to F
  "#ff6666",
  "#f0a731",
  "#f4d95b",
  "#66ff66",
  "#58c8f4",
  "#5b76f4",
  "#f45bed",
];

let unique_id = 0;

let unsaved_changes = false;

const LAYOUT_HORIZONTAL = 0;
const LAYOUT_VERTICAL = 1;
let cur_layout = LAYOUT_HORIZONTAL;

// Contains [[header, input, label]]
let all_headers = [];
let headers_orig_min_width;

// DOM elems
let untiered_images;
let tierlist_div;
let dragged_image;
// image currently being viewed as modal
let modal_image_viewed;

// Used in drop() logic for placing items within a tier
let old_item_index;

// Used to add and remove the placement marker
let placement_marker_div;

// Enlarge image elements
const modal = document.getElementById("imageModal");
const modal_image = document.getElementById("modalImage");
const modal_caption_input = document.getElementById("modalCaptionInput");
const modal_caption_label = document.getElementById("modalCaptionLabel");
const modal_close_button = document.getElementById("closeModal");

function reset_row(row) {
  row.querySelectorAll("span.item").forEach((item) => {
    for (let i = 0; i < item.children.length; ++i) {
      let img = item.children[i];
      item.removeChild(img);
      untiered_images.appendChild(img);
    }
    item.parentNode.removeChild(item);
  });
}

// Removes all rows from the tierlist, alongside their content.
// Also empties the untiered images.
function hard_reset_list() {
  tierlist_div.innerHTML = "";
  untiered_images.innerHTML = "";
}

// Places back all the tierlist content into the untiered pool.
function soft_reset_list() {
  tierlist_div.querySelectorAll(".row").forEach(reset_row);
  unsaved_changes = true;
}

window.addEventListener("load", () => {
  untiered_images = document.querySelector(".images");
  tierlist_div = document.querySelector(".tierlist");

  for (let i = 0; i < DEFAULT_TIERS.length; ++i) {
    add_row(i, DEFAULT_TIERS[i]);
  }
  recompute_header_colors();

  headers_orig_min_width = all_headers[0][0].clientWidth;

  make_accept_drop(document.querySelector(".images"));

  bind_title_events();

  document.getElementById("load-img-input").addEventListener("input", (evt) => {
    // @Speed: maybe we can do some async stuff to optimize this
    let images = document.querySelector(".images");
    for (let file of evt.target.files) {
      let reader = new FileReader();
      reader.addEventListener("load", (load_evt) => {
        let img = create_img_with_src(load_evt.target.result);
        img.title = file.name;
        images.appendChild(img);
        unsaved_changes = true;
      });
      reader.readAsDataURL(file);
    }
  });

  // Allow copy-pasting image from clipboard
  document.onpaste = (evt) => {
    let clip_data = evt.clipboardData || evt.originalEvent.clipboardData;
    let items = clip_data.items;
    let images = document.querySelector(".images");
    for (let item of items) {
      if (item.kind === "file") {
        let blob = item.getAsFile();
        let reader = new FileReader();
        reader.onload = (load_evt) => {
          let img = create_img_with_src(load_evt.target.result);
          images.appendChild(img);
          unsaved_changes = true;
        };
        reader.readAsDataURL(blob);
      }
    }
  };

  document.getElementById("reset-list-input").addEventListener("click", () => {
    if (
      confirm("Reset Tierlist? (this will place all images back in the pool)")
    ) {
      soft_reset_list();
    }
  });

  document.getElementById("export-input").addEventListener("click", () => {
    let name = prompt("Please give a name to this tierlist");
    if (name) {
      save_tierlist(`${name}.json`);
    }
  });

  document.getElementById("import-input").addEventListener("input", (evt) => {
    if (!evt.target.files) {
      return;
    }
    let file = evt.target.files[0];
    let reader = new FileReader();
    reader.addEventListener("load", (load_evt) => {
      let raw = load_evt.target.result;
      let parsed = JSON.parse(raw);
      if (!parsed) {
        alert("Failed to parse data");
        return;
      }
      hard_reset_list();
      load_tierlist(parsed);
    });
    reader.readAsText(file);
  });

  bind_trash_events();
  bind_toggle_layout_events();

  window.addEventListener("beforeunload", (evt) => {
    if (!unsaved_changes) return null;
    var msg = "You have unsaved changes. Leave anyway?";
    (evt || window.event).returnValue = msg;
    return msg;
  });

  void try_load_tierlist_json();
});

function create_img_with_src(src) {
  let img = document.createElement("img");
  img.src = src;
  img.style.userSelect = "none";
  img.classList.add("draggable");
  img.classList.add("zoomable");
  img.draggable = true;
  img.ondragstart = "event.dataTransfer.setData('text/plain', null)";
  img.addEventListener("mousedown", (evt) => {
    dragged_image = evt.target;
    dragged_image.classList.add("dragged");

    // Grabs the index of the item's original placement prior to being dragged.
    old_item_index = get_item_index(dragged_image);
  });
  // Listener for enlarging image
  img.addEventListener("click", () => {
    modal_image.src = img.src;
    modal_image.alt = img.alt;
    modal_image_viewed = img;
    update_modal_caption(img.title);
    modal.classList.add("visible");
    document.body.style.overflow = "hidden";
  });
  return img;
}

function save(filename, text) {
  unsaved_changes = false;

  var el = document.createElement("a");
  el.setAttribute(
    "href",
    "data:text/html;charset=utf-8," + encodeURIComponent(text),
  );
  el.setAttribute("download", filename);
  el.style.display = "none";
  document.body.appendChild(el);
  el.click();
  document.body.removeChild(el);
}

function save_tierlist(filename) {
  let serialized_tierlist = {
    title: document.querySelector(".title-label").innerText,
    rows: [],
    untiered: [],
    untiered_names: [],
  };
  tierlist_div.querySelectorAll(".row").forEach((row, i) => {
    // Converts and saves the header background color as hex for easy import later.
    let header = row.querySelector(".header");
    let r_value = header.style.backgroundColor
      .replace(/[^\d,]/g, "")
      .split(",")[0];
    let g_value = header.style.backgroundColor
      .replace(/[^\d,]/g, "")
      .split(",")[1];
    let b_value = header.style.backgroundColor
      .replace(/[^\d,]/g, "")
      .split(",")[2];
    let color_hex = rgb_to_hex(r_value, g_value, b_value);

    serialized_tierlist.rows.push({
      name: row
        .querySelector(".header label")
        .innerText.substr(0, MAX_NAME_LEN),
      color: color_hex,
      imgs: [],
      img_names: [],
    });
    row.querySelectorAll("img").forEach((img) => {
      serialized_tierlist.rows[i].imgs.push(img.src);
      serialized_tierlist.rows[i].img_names.push(img.title ?? "");
    });
  });

  let untiered_imgs = document.querySelectorAll(".images img");
  if (untiered_imgs.length > 0) {
    untiered_imgs.forEach((img) => {
      serialized_tierlist.untiered.push(img.src);
      serialized_tierlist.untiered_names.push(img.title ?? "");
    });
  }

  save(filename, JSON.stringify(serialized_tierlist));
}

function load_tierlist(serialized_tierlist) {
  document.querySelector(".title-label").innerText = serialized_tierlist.title;
  for (let idx in serialized_tierlist.rows) {
    let ser_row = serialized_tierlist.rows[idx];
    let elem = add_row(idx, ser_row.name);

    for (let i = 0; i < ser_row.imgs?.length ?? 0; ++i) {
      let img_src = ser_row.imgs[i];
      let img = create_img_with_src(img_src);
      if (ser_row.img_names?.length ?? 0 > i) {
        img.title = ser_row.img_names[i];
      }
      let td = document.createElement("span");
      td.classList.add("item");
      td.appendChild(img);
      let items_container = elem.querySelector(".items");
      items_container.appendChild(td);
    }

    elem.querySelector("label").innerText = ser_row.name;
    // If "color" keys are found in the json, use them for the row header coloring.
    if (ser_row.color !== undefined) {
      let header = elem.querySelector(".header");
      header.style.backgroundColor = ser_row.color;
      header.querySelector(".row-color-picker").value = ser_row.color;
    } else {
      recompute_header_colors();
    }
  }

  if (serialized_tierlist.untiered?.length) {
    let images = document.querySelector(".images");
    for (let i = 0; i < serialized_tierlist.untiered.length; ++i) {
      let img_src = serialized_tierlist.untiered[i];
      let img = create_img_with_src(img_src);
      if (serialized_tierlist.untiered_names?.length ?? 0 > i) {
        img.title = serialized_tierlist.untiered_names[i];
      }
      images.appendChild(img);
    }
  }

  resize_headers();

  unsaved_changes = false;
}

function rgb_to_hex(r, g, b) {
  return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

// Returns the supplied item's index within a row
function get_item_index(elem) {
  let rows = Array.from(tierlist_div.querySelectorAll(".row"));
  let parent_div = elem.parentNode.parentNode.parentNode;
  let idx = rows.indexOf(parent_div);
  if (rows[idx] !== undefined) {
    let image_node_list = rows[idx].querySelectorAll("img");
    for (let i = 0; i < image_node_list.length; i++) {
      if (image_node_list[i] == elem) {
        return i;
      }
    }
  }
  // Bottom images container
  // Note: images manipulated in the bottom container will have a different parent div after being moved
  // This accounts for both cases
  else if (
    parent_div.classList.contains("bottom-container") ||
    parent_div.classList.contains("toggleable-container")
  ) {
    let image_node_list =
      elem.parentNode.parentNode.parentNode.querySelectorAll("img");
    for (let i = 0; i < image_node_list.length; i++) {
      if (image_node_list[i] == elem) {
        // '-4' accounts for the four images in the buttons-container
        // required as part of the parent div changing for moved items
        return i - 4;
      }
    }
  }
  return null;
}

// Sets the item placement marker render location
function set_item_placement_marker_location(elem, is_hovering_row) {
  var h_offset = elem.offsetLeft.toString();
  let hovering_empty_bottom_container = false;

  // Hovering an empty bottom container
  // A normal row and the bottom-container have different marginLeft's
  // This ensures the marker appears correctly on an empty bottom-container
  if (elem.parentNode.classList.contains("bottom-container")) {
    hovering_empty_bottom_container = true;
  }

  // There is an 8px left margin offset before the tier begins (the blank gap)
  // This subtraction accounts for that
  h_offset -= 8;

  if (is_hovering_row && !hovering_empty_bottom_container) {
    // Moves the vertical line to the right
    let position_info;
    let row_header = elem.getElementsByClassName("header");
    row_header = row_header[0];
    if (row_header !== undefined) {
      // Hovering the row-droppable div
      position_info = row_header.getBoundingClientRect();
    } else {
      // Hovering the row header or header label
      position_info = elem.getBoundingClientRect();
    }

    h_offset = position_info.right - 8;
    placement_marker_div.style.marginLeft = h_offset + "px";
  } else {
    placement_marker_div.style.marginLeft = h_offset + "px";
  }

  placement_marker_div.style.top = `${elem.offsetTop}px`;
}

function pre_calc_row_item_placement_marker_location(
  image_node_list,
  drag_enter_img,
) {
  let last_image = image_node_list[image_node_list.length - 1];

  if (last_image !== undefined) {
    // Rows has items
    set_item_placement_marker_location(last_image, true);
  } else {
    // Row is empty
    set_item_placement_marker_location(drag_enter_img, true);
  }
}

function end_drag(evt) {
  // Remove the placement marker after valid and invalid drop
  if (placement_marker_div.parentNode === document.body) {
    document.body.removeChild(placement_marker_div);
  }
  dragged_image?.classList.remove("dragged");
  dragged_image = null;
}

window.addEventListener("mouseup", end_drag);
window.addEventListener("dragend", end_drag);

function make_accept_drop(elem) {
  elem.classList.add("droppable");

  let target_item_index;
  let drag_enter_img;

  // Used to add and remove the placement marker
  placement_marker_div = document.createElement("div");
  placement_marker_div.classList.add("vl");

  elem.addEventListener("dragenter", (evt) => {
    drag_enter_img = evt.target;
    drag_enter_img.classList.add("drag-entered");
    // Grabs the index of the item that the dragged item is hovering.
    // Used for placing items within the row
    target_item_index = get_item_index(drag_enter_img);

    // Hovering a row
    if (
      drag_enter_img.classList.contains("row") ||
      drag_enter_img.classList.contains("images")
    ) {
      let image_node_list = drag_enter_img.querySelectorAll("img");

      pre_calc_row_item_placement_marker_location(
        image_node_list,
        drag_enter_img,
      );
    }
    // Hovering a row label or header
    else if (drag_enter_img.parentNode.classList.contains("row")) {
      let image_node_list = drag_enter_img.parentNode.querySelectorAll("img");

      pre_calc_row_item_placement_marker_location(
        image_node_list,
        drag_enter_img,
      );
    }
    // Hovering an item (image)
    else if (drag_enter_img.classList.contains("draggable")) {
      set_item_placement_marker_location(drag_enter_img, false);
    }

    document.body.appendChild(placement_marker_div);
  });

  elem.addEventListener("dragleave", (evt) => {
    evt.target.classList.remove("drag-entered");
  });

  elem.addEventListener("dragover", (evt) => {
    evt.preventDefault();
  });

  elem.addEventListener("drop", (evt) => {
    evt.preventDefault();
    evt.target.classList.remove("drag-entered");

    if (!dragged_image) {
      return;
    }

    let old_item_row;

    let dragged_image_parent = dragged_image.parentNode;
    if (
      dragged_image_parent.tagName.toUpperCase() === "SPAN" &&
      dragged_image_parent.classList.contains("item")
    ) {
      // We were already in a tier
      let containing_tr = dragged_image_parent.parentNode;

      // This is the same as setting the variable at the start of the grab
      old_item_row = containing_tr.parentNode;

      containing_tr.removeChild(dragged_image_parent);
    } else {
      dragged_image_parent.removeChild(dragged_image);
    }
    let td = document.createElement("span");
    td.classList.add("item");
    td.appendChild(dragged_image);
    let items_container = elem.querySelector(".items");
    if (!items_container) {
      // Quite lazy hack for <section class='images'>
      items_container = elem;
    }

    // Checks if the item is moving within the same row
    // Used as a fix along with target_item_index to ensure the item is placed to the left of the target
    // For example: Without this, on the same row, moving an item from index 2 -> 5 will place the item
    // to the right of the image (target item). This will ensure the image will always be to the left
    // of the target.
    if (
      items_container.parentNode === old_item_row &&
      old_item_index < target_item_index
    ) {
      // Same row
      target_item_index = target_item_index - 1;
    }

    // Dragged onto the row
    // Appends the item instead of using the index
    if (evt.target.classList.contains("row")) {
      // This is a row
      items_container.appendChild(td);
    } else {
      items_container.insertBefore(
        td,
        items_container.children[target_item_index],
      );
    }

    unsaved_changes = true;
  });
}

function enable_edit_on_click(container, input, label, row_color_input) {
  function change_label(evt) {
    input.style.display = "none";
    label.innerText = input.value;
    label.style.display = "inline";

    // Prevents exception when this function is called for the title, and not a row
    if (row_color_input !== undefined) {
      container.style.backgroundColor = row_color_input.value;
      row_color_input.style.display = "none";
    }

    if (evt.target === modal_caption_input) {
      update_modal_caption(modal_caption_input.value);
    }

    unsaved_changes = true;
  }

  // Close the header and apply header edits if the row is open.
  let evt_timestamp;
  container.addEventListener("focusout", (evt) => {
    if (
      evt.target.classList.value !== "row-color-picker" &&
      evt.relatedTarget !== null
    ) {
      if (evt.relatedTarget.classList.value === "row-color-picker") {
        // Do nothing
        label.innerText = input.value;
        evt_timestamp = evt.timeStamp;
      }
      // Grace period is 200 milliseconds
      // Required for Firefox as a focusout event exemption
      // When opening the color picker, an additional focusout event is called
      // This filters out the event so the header isn't closed
    } else if (evt.timeStamp <= evt_timestamp + 200) {
      // Do nothing
    } else {
      change_label(evt);
    }
  });

  container.addEventListener("click", (evt) => {
    // Close the header and apply header edits if the header is open.
    // Only occurs when the header is selected.
    if (
      evt.target.classList.value === "header" &&
      input.style.display === "inline"
    ) {
      change_label(evt);
    } else {
      label.style.display = "none";
      input.value = label.innerText.substr(0, MAX_NAME_LEN);
      input.style.display = "inline";
      input.style.textAlign = "center";
      input.select();

      // Prevents exception when this function is called for the title, and not a row
      if (row_color_input !== undefined) {
        row_color_input.style.display = "inline";
      }
    }
  });

  container.addEventListener("keydown", (evt) => {
    // change label on enter
    if (evt.keyCode === 13 && input.style.display === "inline") {
      change_label(evt);
    }
  });
}

function bind_title_events() {
  let titles = document.querySelectorAll(".title");
  for (let title of titles) {
    let label = title.querySelector("label");
    let input = title.querySelector("input");
    enable_edit_on_click(title, input, label);
  }
}

function create_label_input(row, row_idx, row_name) {
  let input = document.createElement("input");
  input.id = `input-tier-${unique_id++}`;
  input.type = "text";
  input.addEventListener("change", resize_headers);
  let label = document.createElement("label");
  label.htmlFor = input.id;
  label.innerText = row_name;

  let header = row.querySelector(".header");
  all_headers.splice(row_idx, 0, [header, input, label]);
  header.appendChild(label);
  header.appendChild(input);

  let row_color_input = document.createElement("input");
  row_color_input.type = "color";
  row_color_input.classList.add("row-color-picker");
  row_color_input.value = TIER_COLORS[row_idx % TIER_COLORS.length];
  row_color_input.style.padding = "0px";
  row_color_input.style.width = "100px";
  row_color_input.style.height = "100px";
  row_color_input.style.display = "none";
  header.appendChild(row_color_input);

  enable_edit_on_click(header, input, label, row_color_input);
}

function resize_headers() {
  let max_width = headers_orig_min_width;
  for (let [other_header, _i, label] of all_headers) {
    max_width = Math.max(max_width, label.clientWidth);
  }

  for (let [other_header, _i2, _l2] of all_headers) {
    other_header.style.minWidth = `${max_width}px`;
  }
}

function add_row(index, name) {
  let div = document.createElement("div");
  let header = document.createElement("span");
  let items = document.createElement("span");
  div.classList.add("row");
  header.classList.add("header");
  items.classList.add("items");
  div.appendChild(header);
  div.appendChild(items);
  let row_buttons = document.createElement("div");
  row_buttons.classList.add("row-buttons");
  let btn_plus_up = document.createElement("input");
  btn_plus_up.type = "button";
  btn_plus_up.value = "+";
  btn_plus_up.title = "Add row above";
  btn_plus_up.addEventListener("click", (evt) => {
    let parent_div = evt.target.parentNode.parentNode;
    let rows = Array.from(tierlist_div.children);
    let idx = rows.indexOf(parent_div);
    console.assert(idx >= 0);
    add_row(idx, "");
    recompute_header_colors(idx);
  });
  let btn_rm = document.createElement("input");
  btn_rm.type = "button";
  btn_rm.value = "-";
  btn_rm.title = "Remove row";
  btn_rm.addEventListener("click", (evt) => {
    let rows = Array.from(tierlist_div.querySelectorAll(".row"));
    if (rows.length < 2) return;
    let parent_div = evt.target.parentNode.parentNode;
    let idx = rows.indexOf(parent_div);
    console.assert(idx >= 0);
    if (
      rows[idx].querySelectorAll("img").length === 0 ||
      confirm(
        `Remove tier ${rows[idx].querySelector(".header label").innerText}? (This will move back all its content to the untiered pool)`,
      )
    ) {
      rm_row(idx);
    }
  });
  let btn_plus_down = document.createElement("input");
  btn_plus_down.type = "button";
  btn_plus_down.value = "+";
  btn_plus_down.title = "Add row below";
  btn_plus_down.addEventListener("click", (evt) => {
    let parent_div = evt.target.parentNode.parentNode;
    let rows = Array.from(tierlist_div.children);
    let idx = rows.indexOf(parent_div);
    console.assert(idx >= 0);
    add_row(idx + 1, name);
    recompute_header_colors(idx + 1);
  });
  row_buttons.appendChild(btn_plus_up);
  row_buttons.appendChild(btn_rm);
  row_buttons.appendChild(btn_plus_down);
  div.appendChild(row_buttons);

  let rows = tierlist_div.children;
  if (index === rows.length) {
    tierlist_div.appendChild(div);
  } else {
    let nxt_child = rows[index];
    tierlist_div.insertBefore(div, nxt_child);
  }

  make_accept_drop(div);
  create_label_input(div, index, name);

  return div;
}

function rm_row(idx) {
  let row = tierlist_div.children[idx];
  reset_row(row);
  tierlist_div.removeChild(row);
}

function recompute_header_colors(idx) {
  // Computes the colors for the supplied row index, or if undefined, all the row headers.
  if (idx === undefined) {
    tierlist_div.querySelectorAll(".row").forEach((row, row_idx) => {
      let color = TIER_COLORS[row_idx % TIER_COLORS.length];
      let header = row.querySelector(".header");
      header.style.backgroundColor = color;
      header.querySelector(".row-color-picker").value = color;
    });
  } else {
    let rows = Array.from(tierlist_div.querySelectorAll(".row"));
    let color = TIER_COLORS[idx % TIER_COLORS.length];
    let header = rows[idx].querySelector(".header");
    header.style.backgroundColor = color;
    header.querySelector(".row-color-picker").value = color;
  }
}

function bind_trash_events() {
  let trash = document.getElementById("trash");
  trash.classList.add("droppable");
  trash.addEventListener("dragenter", (evt) => {
    evt.preventDefault();
    evt.target.src = trashBinOpenIcon.src;
  });
  trash.addEventListener("dragexit", (evt) => {
    evt.preventDefault();
    evt.target.src = trashBin.src;
  });
  trash.addEventListener("dragover", (evt) => {
    evt.preventDefault();
  });
  trash.addEventListener("drop", (evt) => {
    evt.preventDefault();
    evt.target.src = trashBin.src;
    if (dragged_image) {
      let dragged_image_parent = dragged_image.parentNode;
      if (
        dragged_image_parent.tagName.toUpperCase() === "SPAN" &&
        dragged_image_parent.classList.contains("item")
      ) {
        // We were already in a tier
        let containing_tr = dragged_image_parent.parentNode;
        containing_tr.removeChild(dragged_image_parent);
      }
      dragged_image.remove();
    }
  });
}

function bind_toggle_layout_events() {
  let toggle = document.getElementById("toggle-layout");
  toggle.addEventListener("click", () => {
    set_layout((cur_layout + 1) % 2);
  });
}

function set_layout(layout) {
  let main = document.getElementsByClassName("main-content")[0];
  if (layout === LAYOUT_VERTICAL) {
    main.classList.add("vertical");
  } else {
    main.classList.remove("vertical");
  }
  cur_layout = layout;
}

function is_url(str) {
  try {
    new URL(str);
    return true;
  } catch (e) {
    return false;
  }
}

// Fetches a tierlist JSON file from the 'url' query parameter and loads it
async function try_load_tierlist_json() {
  const load_from_url = new URLSearchParams(window.location.search).get("url");
  if (load_from_url !== null && is_url(load_from_url)) {
    try {
      let result = await fetch(load_from_url);
      result = await result.json();
      hard_reset_list();
      load_tierlist(result);
    } catch (e) {
      console.error(e);
    }
  }
}

function update_modal_caption(new_value) {
  modal_caption_input.value = new_value;
  modal_caption_label.innerText = new_value || "(untitled)";
}

function close_modal() {
  if (modal_image_viewed) {
    modal_image_viewed.title = modal_caption_input.value ?? "";
    modal_image_viewed = null;
  }
  modal.classList.remove("visible");
  modal_image.src = "";
  update_modal_caption("");
  document.body.style.overflow = "";
}

// Close when pressing the X button
modal_close_button.addEventListener("click", close_modal);

// Close when clicking the dark background
modal.addEventListener("click", (evt) => {
  if (evt.target === modal) {
    close_modal();
  }
});

// Close when pressing Escape
document.addEventListener("keydown", (evt) => {
  if (evt.key === "Escape" && modal.classList.contains("visible")) {
    close_modal();
  }
});
