/* =========================
   1. DATA
========================= */

let items = [];
let tagGroups = {};


/* =========================
   3. VARIABLES
========================= */

let images;
let activeTags = [];
let currentIndex = 0;
let currentMatches = [];
let selectedSubmitTags = new Set();

const DISCIPLINES = ["architecture", "art", "object", "design"];
const LOCATION_GROUP = "Location";
const LOCATION_COUNTRY_GROUP = "Location (country)";
const LOCATION_CITY_GROUP = "Location (city)";
const LOCATION_LANDSCAPE_GROUP = "Location (landscape)";
const LOCATION_SUBGROUPS = [LOCATION_COUNTRY_GROUP, LOCATION_CITY_GROUP, LOCATION_LANDSCAPE_GROUP];
const LOCATION_COUNTRIES = new Set([
  "belgium", "brazil", "denmark", "france", "germany", "italy", "niger", "switzerland", "uk", "usa"
]);
const LOCATION_CITIES = new Set([
  "basel", "berlin", "bordeaux", "marseille", "paris", "prague", "sao-paulo", "turin", "vienna", "zurich"
]);
const LOCATION_LANDSCAPES = new Set([
  "coast", "desert", "forest", "mountains"
]);
const CATEGORY_LABELS = {
  "Wer hats mir gezeigt?": "Shown by"
};
const EDITOR_SESSION = "alea-editor-session";
const TITLE_FIRST_NAME_HINTS = new Set([
  "adolf", "alvar", "bernard", "christian", "giacomo", "giancarlo", "giuseppe",
  "gordon", "inger", "jean-philippe", "johannes", "leonardo", "ludwig",
  "nicola", "nicolas", "peter", "rene", "renzo", "richard", "valerio"
]);


/* =========================
   4. INITIALIZE
========================= */

init();

async function init() {
  const remoteData = await loadRemoteReferenceDataWhenReady();
  applyReferenceData(remoteData || { items: [], tagGroups: {} });
  initializePage();
}

function runInitStep(name, fn) {
  try {
    fn();
  } catch (error) {
    console.error(`Could not initialize ${name}.`, error);
  }
}

function createSupabaseClient() {
  const config = window.supabaseConfig || {};
  return Boolean(config.url && config.anonKey);
}

function getSupabaseConfig() {
  const config = window.supabaseConfig || {};
  const url = String(config.url || "").replace(/\/$/, "");
  const anonKey = String(config.anonKey || "");

  if (!url || !anonKey) {
    throw new Error("Supabase is not configured.");
  }

  return { url, anonKey };
}

function getSupabaseHeaders(extraHeaders = {}) {
  const { anonKey } = getSupabaseConfig();

  return {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    ...extraHeaders
  };
}

async function supabaseGet(path, query = {}) {
  const { url } = getSupabaseConfig();
  const requestUrl = new URL(`${url}/rest/v1/${path}`);

  Object.entries(query).forEach(([key, value]) => {
    requestUrl.searchParams.set(key, value);
  });

  const response = await fetch(requestUrl.toString(), {
    headers: getSupabaseHeaders()
  });

  if (!response.ok) {
    throw new Error(await getSupabaseErrorMessage(response));
  }

  return response.json();
}

async function supabaseRpc(functionName, payload) {
  const { url } = getSupabaseConfig();
  const response = await fetch(`${url}/rest/v1/rpc/${functionName}`, {
    method: "POST",
    headers: getSupabaseHeaders({
      "Content-Type": "application/json"
    }),
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    return { data: null, error: new Error(await getSupabaseErrorMessage(response)) };
  }

  const text = await response.text();
  return {
    data: text ? JSON.parse(text) : null,
    error: null
  };
}

async function supabaseInsert(table, record) {
  const { url } = getSupabaseConfig();
  const response = await fetch(`${url}/rest/v1/${table}`, {
    method: "POST",
    headers: getSupabaseHeaders({
      "Content-Type": "application/json",
      Prefer: "return=minimal"
    }),
    body: JSON.stringify(record)
  });

  if (!response.ok) {
    return { error: new Error(await getSupabaseErrorMessage(response)) };
  }

  return { error: null };
}

async function getSupabaseErrorMessage(response) {
  const text = await response.text();

  try {
    const data = JSON.parse(text);
    return data.message || data.error || text || response.statusText;
  } catch (error) {
    return text || response.statusText;
  }
}

function applyReferenceData(data) {
  const groups = { ...data.tagGroups };
  if (groups.Disziplin) {
    groups.Discipline = [...(groups.Discipline || []), ...groups.Disziplin];
    delete groups.Disziplin;
  }
  const disciplines = [...new Set([...DISCIPLINES, ...(groups.Discipline || [])])];
  // Keep the existing archive filterable until the one-time migration is run.
  items = (data.items || []).map(item => {
    if (!groups.Discipline && Date.parse(item.created_at) < Date.parse("2026-12-27T00:00:00+01:00")
        && !item.tags.some(tag => disciplines.includes(tag))) {
      return { ...item, tags: [...item.tags, "architecture"] };
    }
    return item;
  });
  if (document.querySelector(".gallery")) shuffleItems();
  tagGroups = organizeTagGroups(deduplicateTagGroups({ ...groups, Discipline: disciplines }));
}

function initializePage() {
  runInitStep("gallery", generateGallery);
  images = document.querySelectorAll(".gallery .item");
  runInitStep("filter buttons", generateButtons);
  runInitStep("filter categories", initFilterCategories);
  runInitStep("filter controls", initFilterControls);
  runInitStep("tag searches", initTagSearches);
  runInitStep("submit form", initSubmitForm);
  runInitStep("submit guide", initSubmitGuide);
  runInitStep("mobile notice", initMobileNotice);
  runInitStep("print tags", updatePrintTags);
}

function refreshRenderedReferenceData() {
  runInitStep("gallery", generateGallery);
  images = document.querySelectorAll(".gallery .item");
  runInitStep("filter buttons", generateButtons);
  runInitStep("submit tag selector", createSubmitTagSelector);
  runInitStep("submit field suggestions", initSubmitFieldSuggestions);
  updateFilterActionVisibility();
  filterImages();
}

function initMobileNotice() {
  const isSmallScreen = window.matchMedia("(max-width: 700px)").matches;
  const storageKey = "alea-mobile-notice-dismissed";

  if (!isSmallScreen) return;

  try {
    if (localStorage.getItem(storageKey) === "true") return;
  } catch (error) {
    console.warn("Could not read mobile notice preference.", error);
  }

  const notice = document.createElement("div");
  notice.className = "mobile-notice visible";

  const dialog = document.createElement("div");
  dialog.className = "mobile-notice-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");

  const text = document.createElement("p");
  text.textContent = "This website is best enjoyed on a computer.";

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "OK";

  button.addEventListener("click", () => {
    notice.classList.remove("visible");

    try {
      localStorage.setItem(storageKey, "true");
    } catch (error) {
      console.warn("Could not save mobile notice preference.", error);
    }
  });

  dialog.appendChild(text);
  dialog.appendChild(button);
  notice.appendChild(dialog);
  document.body.appendChild(notice);
}

async function loadRemoteReferenceData(withNotes = true) {
  if (!createSupabaseClient()) {
    return null;
  }

  try {
    const [references, groups] = await Promise.all([
      supabaseGet("references", {
        select: "id,image,source,title,tags,created_at" + (withNotes ? ",notes" : ""),
        status: "eq.approved",
        order: "created_at.desc"
      }),
      supabaseGet("tag_groups", {
        select: "group_name,tags",
        order: "sort_order.asc"
      })
    ]);

    return {
      items: normalizeReferenceItems(references || []),
      tagGroups: buildTagGroups(groups)
    };
  } catch (error) {
    if (withNotes && /notes/i.test(error.message)) return loadRemoteReferenceData(false);
    console.warn("Could not load Supabase data.", error);
    return null;
  }
}

async function loadRemoteReferenceDataWhenReady() {
  return loadRemoteReferenceData();
}

function buildTagGroups(groups) {
  const mergedGroups = {};

  if (!groups || groups.length === 0) {
    return mergedGroups;
  }

  return groups.reduce((result, group) => {
    result[group.group_name] = mergeTagGroupData(
      result[group.group_name],
      normalizeTagList(group.tags)
    );
    return result;
  }, mergedGroups);
}

function mergeTagGroupData(existingGroupData, incomingTags) {
  const mergedTags = [...new Set([
    ...flattenTags(existingGroupData),
    ...normalizeTagList(incomingTags)
  ])].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));

  if (Array.isArray(existingGroupData) && Array.isArray(existingGroupData[0])) {
    return existingGroupData.map((section, index) => {
      const sectionTags = index === 0
        ? mergedTags.filter(tag => getLocationSectionIndex(tag) === 0)
        : index === 1
          ? mergedTags.filter(tag => getLocationSectionIndex(tag) === 1)
          : mergedTags.filter(tag => getLocationSectionIndex(tag) === 2);

      return normalizeTagList(sectionTags).sort((a, b) =>
        a.localeCompare(b, "en", { sensitivity: "base" })
      );
    });
  }

  return mergedTags;
}

function normalizeReferenceItems(referenceItems) {
  return referenceItems.map(normalizeReferenceItem);
}

function getReferenceKey(item) {
  return `${item.image || ""}|${item.source || ""}|${item.title || ""}`;
}

function flattenTags(groupData) {
  if (!Array.isArray(groupData)) {
    return [];
  }

  if (Array.isArray(groupData[0])) {
    return groupData.reduce((allTags, section) => allTags.concat(section), []);
  }

  return groupData;
}

function listIncludes(list, value) {
  return Array.isArray(list) && list.indexOf(value) !== -1;
}

function getNewTagValues(newTagsByCategory) {
  return Object.keys(newTagsByCategory).reduce((allTags, category) => {
    return allTags.concat(newTagsByCategory[category]);
  }, []);
}

function normalizeReferenceItem(item) {
  return {
    ...item,
    tags: normalizeTagList(item.tags)
  };
}

function normalizeTagGroups(groups) {
  return Object.entries(groups || {}).reduce((result, [category, groupData]) => {
    if (Array.isArray(groupData) && Array.isArray(groupData[0])) {
      result[category] = groupData.map(section => normalizeTagList(section));
    } else {
      result[category] = normalizeTagList(groupData);
    }

    return result;
  }, {});
}

function normalizeTagList(tags) {
  const translated = new Map([["architektur", "architecture"], ["kunst", "art"], ["objekt", "object"]]);
  return [...new Set((tags || []).map(cleanTag).map(tag => translated.get(tag) || tag).filter(Boolean))];
}

function getAllTagEntries() {
  const entries = [];

  getVisibleTagGroupNames().forEach(category => {
    const groupData = category === LOCATION_GROUP ? getLocationSections() : tagGroups[category];

    [...new Set(flattenTags(groupData).map(tag => cleanTag(tag)).filter(Boolean))]
      .forEach(tag => {
        entries.push({ category: getCategoryLabel(category), tag });
      });
  });

  return entries.sort((a, b) => a.tag.localeCompare(b.tag, "en", { sensitivity: "base" }));
}

function getCategoryLabel(category) {
  return CATEGORY_LABELS[category] || category;
}

function getVisibleTagGroupNames() {
  return ["Discipline", ...Object.keys(tagGroups).filter(category => category !== "Discipline" && !listIncludes(LOCATION_SUBGROUPS, category))];
}

function organizeTagGroups(groups) {
  const organizedGroups = { ...(groups || {}) };
  organizedGroups[LOCATION_GROUP] = getLocationSections(organizedGroups);
  return organizedGroups;
}

function deduplicateTagGroups(groups) {
  const preferredCategories = {
    interior: "Elements",
    extension: "Typology"
  };
  const normalizedGroups = normalizeTagGroups(groups);

  Object.entries(preferredCategories).forEach(([tag, preferredCategory]) => {
    Object.keys(normalizedGroups).forEach(category => {
      if (category === preferredCategory) return;

      const groupData = normalizedGroups[category];
      if (Array.isArray(groupData) && Array.isArray(groupData[0])) {
        normalizedGroups[category] = groupData.map(section => section.filter(item => item !== tag));
        return;
      }

      normalizedGroups[category] = flattenTags(groupData).filter(item => item !== tag);
    });
  });

  return normalizedGroups;
}

function getLocationSections(groups = tagGroups) {
  const sections = [new Set(), new Set(), new Set()];
  const locationTags = normalizeTagList(flattenTags(groups[LOCATION_GROUP]));
  const countryTags = new Set(normalizeTagList(groups[LOCATION_COUNTRY_GROUP]));
  const cityTags = new Set(normalizeTagList(groups[LOCATION_CITY_GROUP]));
  const landscapeTags = new Set(normalizeTagList(groups[LOCATION_LANDSCAPE_GROUP]));

  locationTags.forEach(tag => {
    sections[getLocationSectionIndex(tag, cityTags, landscapeTags)].add(tag);
  });

  countryTags.forEach(tag => sections[0].add(tag));
  cityTags.forEach(tag => sections[1].add(tag));
  landscapeTags.forEach(tag => sections[2].add(tag));

  return sections.map(section =>
    [...section].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }))
  );
}

function getLocationSectionIndex(tag, cityTags = new Set(), landscapeTags = new Set()) {
  if (cityTags.has(tag) || LOCATION_CITIES.has(tag)) return 1;
  if (landscapeTags.has(tag) || LOCATION_LANDSCAPES.has(tag)) return 2;
  return 0;
}


/* =========================
   5. GENERATE GALLERY
========================= */

function initFilterCategories() {
  const filterGroups = document.querySelectorAll(".filter-group");

  filterGroups.forEach(group => {
    const title = group.querySelector("h2");

    if (!title) return;

    title.addEventListener("click", () => {
      group.classList.toggle("pinned");
    });
  });
}

function shuffleItems() {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}

function initFilterControls() {
  const shuffle = document.getElementById("shuffle");
  if (shuffle) shuffle.addEventListener("click", () => {
    const gallery = document.querySelector(".gallery");
    const cards = new Map(items.map((item, i) => [item, images[i]]));
    shuffleItems();
    items.forEach(item => gallery.appendChild(cards.get(item)));
    images = gallery.querySelectorAll(".item");
    currentIndex = 0;
    filterImages();
  });

  const filterToggle = document.getElementById("imageCount");
  const filters = document.querySelector(".filters");
  const clearFilters = document.getElementById("clearFilters");

  if (filterToggle && filters) {
    filterToggle.addEventListener("click", () => {
      filters.classList.toggle("open");
    });
  }

  if (clearFilters) {
    clearFilters.addEventListener("click", () => {
      resetFilters();
    });
  }

  updateFilterActionVisibility();
}

function initTagSearches() {
  initTagSearch({
    inputId: "filterTagSearch",
    suggestionsId: "filterTagSuggestions",
    onSelect: selectFilterTag,
    isSelected: tag => listIncludes(activeTags, tag)
  });

  initTagSearch({
    inputId: "submitTagSearch",
    suggestionsId: "submitTagSuggestions",
    onSelect: selectSubmitTag,
    isSelected: tag => selectedSubmitTags.has(tag)
  });
}

function initTagSearch({ inputId, suggestionsId, onSelect, isSelected = () => false }) {
  const input = document.getElementById(inputId);
  const suggestions = document.getElementById(suggestionsId);
  let activeIndex = -1;

  if (!input || !suggestions) return;

  input.addEventListener("input", () => {
    activeIndex = renderTagSuggestions(input, suggestions, onSelect, isSelected);
  });

  input.addEventListener("focus", () => {
    activeIndex = renderTagSuggestions(input, suggestions, onSelect, isSelected);
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!suggestions.classList.contains("open")) {
        activeIndex = renderTagSuggestions(input, suggestions, onSelect, isSelected);
      }
      const buttons = [...suggestions.querySelectorAll("button")];
      if (!buttons.length) return;
      activeIndex = Math.min(activeIndex + 1, buttons.length - 1);
      updateActiveSuggestion(buttons, activeIndex);
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!suggestions.classList.contains("open")) {
        activeIndex = renderTagSuggestions(input, suggestions, onSelect, isSelected);
      }
      const buttons = [...suggestions.querySelectorAll("button")];
      if (!buttons.length) return;
      activeIndex = Math.max(activeIndex - 1, 0);
      updateActiveSuggestion(buttons, activeIndex);
    }

    if (event.key === "Enter") {
      const buttons = [...suggestions.querySelectorAll("button")];
      if (!buttons.length || !suggestions.classList.contains("open")) return;
      event.preventDefault();
      buttons[Math.max(activeIndex, 0)].click();
      activeIndex = -1;
    }

    if (event.key === "Escape") {
      suggestions.classList.remove("open");
      activeIndex = -1;
    }
  });

  document.addEventListener("click", (event) => {
    if (event.target === input || suggestions.contains(event.target)) return;
    suggestions.classList.remove("open");
    activeIndex = -1;
  });
}

function updateActiveSuggestion(buttons, activeIndex) {
  buttons.forEach((button, index) => {
    button.classList.toggle("active", index === activeIndex);
  });

  if (buttons[activeIndex]) {
    buttons[activeIndex].scrollIntoView({ block: "nearest" });
  }
}

function renderTagSuggestions(input, suggestions, onSelect, isSelected = () => false) {
  const query = cleanSearchQuery(input.value);
  suggestions.innerHTML = "";

  if (query.length === 0) {
    suggestions.classList.remove("open");
    return -1;
  }

  const matches = getAllTagEntries()
    .filter(({ tag }) => tag.indexOf(query) !== -1)
    .slice(0, 12);

  matches.forEach(({ category, tag }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.classList.toggle("selected", isSelected(tag));

    const tagName = document.createElement("span");
    tagName.className = "suggestion-tag";
    tagName.textContent = tag;

    const categoryName = document.createElement("span");
    categoryName.className = "suggestion-category";
    categoryName.textContent = category;

    button.appendChild(tagName);
    button.appendChild(categoryName);

    button.addEventListener("click", () => {
      onSelect(tag);
      input.value = "";
      suggestions.classList.remove("open");
    });
    suggestions.appendChild(button);
  });

  suggestions.classList.toggle("open", matches.length > 0);
  const activeIndex = matches.length > 0 ? 0 : -1;
  updateActiveSuggestion([...suggestions.querySelectorAll("button")], activeIndex);
  return activeIndex;
}

function cleanSearchQuery(value) {
  return cleanTag(value).replace(/-$/g, "");
}

function openReferenceEditor(item) {
  if (!item.id) {
    window.alert("This reference can only be edited after it has been saved in Supabase.");
    return;
  }

  window.location.href = `edit.html?id=${encodeURIComponent(item.id)}`;
}

function setReferenceImage(image, item) {
  const original = item.image || "";
  const local = window.referenceImages?.[original];
  if (local) image.addEventListener("error", event => {
    event.stopImmediatePropagation();
    image.src = original;
  }, { once: true });
  image.src = local || original;
}

function openReference(item) {
  const dialog = document.getElementById("referenceDetail");
  const link = dialog.querySelector("a");
  const photo = link.querySelector("img");
  const tags = dialog.querySelector(".detail-tags");
  link.removeAttribute("href");
  link.removeAttribute("title");
  if (/^https?:\/\//i.test(item.source || "")) {
    link.href = item.source;
    link.title = "Open source in a new tab";
  }
  // Replace the image so fallback listeners belong to this reference only.
  const image = document.createElement("img");
  image.alt = item.title;
  setReferenceImage(image, item);
  photo.replaceWith(image);
  const { author, project } = splitReferenceTitle(item.title);
  dialog.querySelector("#detailTitle strong").textContent = project ? author : "";
  dialog.querySelector("#detailTitle span").textContent = project || item.title;
  const notes = (item.notes || "").trim();
  dialog.querySelector(".detail-notes").hidden = !notes;
  dialog.querySelector(".detail-notes p").textContent = notes;
  tags.replaceChildren();
  item.tags.forEach(tag => {
    const button = document.createElement("button");
    button.textContent = tag;
    button.classList.toggle("selected", activeTags.includes(tag));
    button.onclick = () => {
      dialog.close();
      selectFilterTag(tag);
      document.querySelector(".filters").scrollIntoView({ block: "start" });
    };
    tags.appendChild(button);
  });
  dialog.querySelector(".detail-edit").onclick = () => openReferenceEditor(item);
  dialog.onclick = event => {
    if (event.target === dialog) dialog.close();
  };
  dialog.showModal();
  dialog.scrollTop = 0;
}

function generateGallery() {
  const gallery = document.querySelector(".gallery");
  if (!gallery) return;

  gallery.innerHTML = "";

  items.forEach(item => {
    const div = document.createElement("div");
    div.className = "item";
    div.dataset.tags = normalizeTagList(item.tags).join(" ");
    div.dataset.id = item.id || "";
    div.dataset.referenceKey = getReferenceKey(item);

    const image = document.createElement("img");
    image.loading = "lazy";
    setReferenceImage(image, item);
    image.addEventListener("error", () => div.classList.add("missing-image"));
    image.alt = item.title;

    const content = document.createElement("button");
    content.className = "reference-card";
    content.type = "button";
    content.setAttribute("aria-haspopup", "dialog");
    content.setAttribute("aria-label", item.title);
    content.onclick = () => openReference(item);
    const title = document.createElement("span");
    title.className = "card-caption";
    const { author, project } = splitReferenceTitle(item.title);
    if (author && project) {
      const name = document.createElement("strong");
      name.textContent = author;
      title.append(name);
    }
    const work = document.createElement("span");
    work.textContent = project || item.title;
    title.append(work);
    content.append(image, title);

    const edit = document.createElement("button");
    edit.className = "card-edit";
    edit.type = "button";
    edit.textContent = "⋮";
    edit.setAttribute("aria-label", "Edit " + item.title);
    edit.title = "Edit";
    edit.onclick = () => openReferenceEditor(item);
    div.append(content, edit);

    gallery.appendChild(div);
  });

  updateImageCount(items.length);
}

const imageTypes = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"], ["image/gif", "gif"]
]);
let uploadedFile;
let uploadedUrl;

function initImageDrop() {
  const input = document.getElementById("imageFile");
  const drop = input.closest(".image-drop");
  const preview = drop.querySelector("img");
  const caption = drop.querySelector("strong");
  const initial = caption.textContent;

  input.addEventListener("change", () => {
    const file = input.files[0];
    URL.revokeObjectURL(preview.src);
    preview.hidden = true;
    preview.removeAttribute("src");
    const error = file && (!imageTypes.has(file.type) || !file.size || file.size > 10485760)
      ? "Choose a JPG, PNG, WebP or GIF up to 10 MB." : "";
    input.setCustomValidity(error);
    caption.textContent = error || file?.name || initial;
    if (!file || error) return;
    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
  });
  drop.addEventListener("dragover", event => {
    event.preventDefault();
    drop.classList.add("dragging");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragging"));
  drop.addEventListener("drop", event => {
    event.preventDefault();
    drop.classList.remove("dragging");
    if (input.disabled) return;
    input.files = event.dataTransfer.files;
    input.dispatchEvent(new Event("change"));
    if (input.files.length !== 1) {
      input.setCustomValidity("Drop one image file.");
      caption.textContent = input.validationMessage;
      preview.hidden = true;
    }
  });
}

async function saveWithImage(record, save) {
  const input = document.getElementById("imageFile");
  const file = input.files[0];
  if (!input.reportValidity() || input.disabled) return { error: new Error("Check the image selection.") };
  const buttons = document.querySelectorAll("#submitForm button[type=submit], #duplicateReference, #deleteReference");
  input.disabled = true;
  buttons.forEach(button => button.disabled = true);
  try {
    if (file && file !== uploadedFile) {
      try {
        await document.querySelector(".image-drop img").decode();
      } catch {
        throw new Error("This image cannot be opened. Choose another file.");
      }
      const { url } = getSupabaseConfig();
      const path = "alea-reference-images/" + crypto.randomUUID() + "." + imageTypes.get(file.type);
      const response = await fetch(url + "/storage/v1/object/" + path, {
        method: "POST",
        headers: getSupabaseHeaders({ "Content-Type": file.type }),
        body: file
      });
      if (!response.ok) throw new Error("Upload failed. " + await getSupabaseErrorMessage(response));
      uploadedFile = file;
      uploadedUrl = url + "/storage/v1/object/public/" + path;
    }
    if (file) record.image = uploadedUrl;
    return await save();
  } catch (error) {
    return { error };
  } finally {
    input.disabled = false;
    buttons.forEach(button => button.disabled = false);
  }
}

function initSubmitForm() {
  const form = document.getElementById("submitForm");
  if (!form) return;

  const status = document.getElementById("submitStatus");
  initImageDrop();
  const isEditMode = document.body.classList.contains("edit-page");
  selectedSubmitTags = new Set();
  runInitStep("submit tag selector", createSubmitTagSelector);
  runInitStep("submit field suggestions", initSubmitFieldSuggestions);
  runInitStep("new submit tags", initNewSubmitTags);

  if (isEditMode) {
    initEditorLogin(form, status);
    return;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!createSupabaseClient()) {
      setSubmitStatus(status, "Supabase is not configured yet.");
      return;
    }

    const formData = new FormData(form);
    const newTagsByCategory = getNewSubmitTagsByCategory();
    const newTags = getNewTagValues(newTagsByCategory);
    const tags = [...new Set([...selectedSubmitTags, ...newTags])];

    const record = {
      image: "",
      source: getFormValue(formData, "source") || null,
      notes: getFormValue(formData, "notes"),
      title: buildSubmitTitle(formData),
      tags,
      submitter_name: getFormValue(formData, "submitter_name") || null,
      status: isAutoApprovedSubmitter(getFormValue(formData, "submitter_name")) ? "approved" : "pending"
    };

    if (!document.getElementById("imageFile").files.length || !record.title || record.tags.length === 0) {
      setSubmitStatus(status, "Please add an image, a title, and at least one tag.");
      return;
    }

    setSubmitStatus(status, "Saving...");

    const { error } = await saveWithImage(record, () => submitReference(record, newTagsByCategory));

    if (error) {
      console.error(error);
      setSubmitStatus(status, error.message || "Saving did not work. Please try again later.");
      return;
    }

    window.location.href = "index.html";
    return;
  });
}

function initSubmitGuide() {
  const prompt = document.getElementById("tagPromptText");
  const copyButton = document.getElementById("copyTagPrompt");
  const status = document.getElementById("copyTagPromptStatus");

  initProjectCheckSearch();

  if (!prompt) return;

  prompt.value = buildTagHelpPrompt();

  if (!copyButton) return;

  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(prompt.value);
      setSubmitStatus(status, "Prompt copied.");
    } catch (error) {
      prompt.select();
      document.execCommand("copy");
      setSubmitStatus(status, "Prompt copied.");
    }
  });
}

function initProjectCheckSearch() {
  initProjectSearch({
    inputId: "projectCheckSearch",
    resultsId: "projectCheckResults",
    emptyText: "Existing matches will appear here.",
    mode: "link"
  });

  initProjectSearch({
    inputId: "filterProjectSearch",
    resultsId: "filterProjectResults",
    emptyText: "",
    mode: "jump"
  });
}

function initProjectSearch({ inputId, resultsId, emptyText, mode = "link" }) {
  const input = document.getElementById(inputId);
  const results = document.getElementById(resultsId);

  if (!input || !results) return;

  renderProjectCheckResults(input.value, results, emptyText, mode);

  input.addEventListener("input", () => {
    renderProjectCheckResults(input.value, results, emptyText, mode);
  });

  document.addEventListener("click", (event) => {
    if (event.target === input || results.contains(event.target)) return;
    results.classList.remove("open");
  });
}

function renderProjectCheckResults(query, results, emptyText = "Existing matches will appear here.", mode = "link") {
  const search = normalizeSearchText(query);
  results.innerHTML = "";
  results.classList.remove("open");

  if (!search) {
    if (!emptyText) return;

    const empty = document.createElement("p");
    empty.textContent = emptyText;
    results.appendChild(empty);
    return;
  }

  const matches = items
    .filter(item => getProjectSearchText(item).includes(search))
    .slice(0, 6);

  if (matches.length === 0) {
    const empty = document.createElement("p");
    empty.textContent = "No approved reference found for this search.";
    results.appendChild(empty);
    results.classList.add("open");
    return;
  }

  const list = document.createElement("ul");

  matches.forEach(item => {
    const row = document.createElement("li");
    const thumbnail = document.createElement("img");
    const details = document.createElement("div");
    const title = mode === "link" && item.source
      ? document.createElement("a")
      : document.createElement("span");
    const tags = document.createElement("small");

    thumbnail.className = "project-check-thumb";
    thumbnail.alt = "";
    thumbnail.loading = "lazy";
    setReferenceImage(thumbnail, item);
    thumbnail.addEventListener("error", () => {
      thumbnail.style.visibility = "hidden";
    });

    title.textContent = item.title || "Untitled reference";

    if (mode === "link" && item.source) {
      title.href = item.source;
      title.target = "_blank";
      title.rel = "noopener noreferrer";
    }

    if (mode === "jump") {
      row.className = "project-jump-result";
      row.tabIndex = 0;
      row.addEventListener("click", () => jumpToReference(item, results));
      row.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        jumpToReference(item, results);
      });
    }

    tags.textContent = normalizeTagList(item.tags).slice(0, 8).join(", ");

    details.appendChild(title);
    if (tags.textContent) details.appendChild(tags);
    row.appendChild(thumbnail);
    row.appendChild(details);
    list.appendChild(row);
  });

  results.appendChild(list);
  results.classList.add("open");
}

function jumpToReference(item, results) {
  const target = findGalleryItem(item);

  if (!target) return;

  if (target.classList.contains("dim")) {
    resetFilters();
  }

  if (results) {
    results.classList.remove("open");
  }

  target.classList.add("jump-highlight");
  target.scrollIntoView({
    behavior: "smooth",
    block: "center"
  });

  window.setTimeout(() => {
    target.classList.remove("jump-highlight");
  }, 1600);
}

function findGalleryItem(item) {
  const itemId = String(item.id || "");
  const itemKey = getReferenceKey(item);

  return [...document.querySelectorAll(".gallery .item")].find(element => {
    if (itemId && element.dataset.id === itemId) return true;
    return element.dataset.referenceKey === itemKey;
  });
}

function getProjectSearchText(item) {
  const titleParts = splitReferenceTitle(item.title);

  return normalizeSearchText([
    item.title,
    titleParts.author,
    titleParts.project,
    item.source,
    item.notes,
    ...(item.tags || [])
  ].join(" "));
}

function normalizeSearchText(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
}

function buildTagHelpPrompt() {
  const tagTemplate = getPromptTagTemplate();

  return `Task: Suggest precise tags for architecture projects and architecture images.

Goal:
Choose suitable tags for one specific project, image, drawing, detail, or reference. The tagging should describe the visible motif as accurately as possible while using project information for context. Do not over-describe the whole project if an aspect is not visible or not relevant in the image.

Available existing tags:
${tagTemplate}

Instructions:
- Prefer existing tags from the list above.
- Add new tags only when they are genuinely useful, for example when an author, place, typology, material, element, form, color, or key theme is missing.
- Clearly mark every new tag as "new".
- Avoid long lists of similar, vague, or redundant tags.
- Briefly research or verify the author, location, typology, key themes, and context when a project link or title is available.
- If image information and project information are both available, the visible image has priority. Project information should only help with context.
- Use lowercase kebab-case for final tags, for example concrete, social-housing, zumthor-peter.

Response structure:
1. Short contextual note, only if helpful.
2. Suggested existing tags by category.
3. New tags, separately marked as "new", only if needed.
4. Compact final tag list.

Now tag this reference:`;
}

function getPromptTagTemplate() {
  const lines = [];

  getVisibleTagGroupNames().forEach(category => {
    const groupData = category === LOCATION_GROUP ? getLocationSections() : tagGroups[category];
    const tags = [...new Set(flattenTags(groupData))]
      .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));

    if (tags.length === 0) return;

    lines.push(`${getCategoryLabel(category)}: ${tags.join(", ")}`);
  });

  return lines.length ? lines.join("\n") : "No existing tags are available yet.";
}

async function initEditorLogin(form, status) {
  const login = document.getElementById("editorLogin");
  const logout = document.getElementById("editorLogout");
  const message = document.getElementById("loginStatus");
  const input = document.getElementById("editorPassword");
  const button = login.querySelector("button");

  let activeToken;
  function unlock(token) {
    activeToken = token;
    try { sessionStorage.setItem(EDITOR_SESSION, token); } catch {}
    login.hidden = true;
    logout.hidden = false;
    form.hidden = false;
    initEditForm(form, status, token);
  }

  logout.onclick = async () => {
    try {
      await supabaseRpc("editor_logout", { p_token: activeToken });
    } finally {
      try { sessionStorage.removeItem(EDITOR_SESSION); } catch {}
      window.location.replace("index.html");
    }
  };
  login.onsubmit = async event => {
    event.preventDefault();
    button.disabled = true;
    try {
      const { data, error } = await supabaseRpc("editor_login", { p_password: input.value });
      if (error || !data) throw error || new Error("Sign-in failed.");
      input.value = "";
      unlock(data);
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  const token = getEditorToken();
  if (!token) return;
  button.disabled = true;
  try {
    const { data } = await supabaseRpc("editor_active", { p_token: token });
    if (data === true) unlock(token);
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}


function initEditForm(form, status, token) {
  const referenceId = new URLSearchParams(window.location.search).get("id");
  const duplicateButton = document.getElementById("duplicateReference");
  const reference = items.find(item => item.id === referenceId);

  if (!reference) {
    setSubmitStatus(status, "Reference not found.");
    return;
  }

  fillEditForm(reference);

  const remove = document.getElementById("deleteReference");
  remove.addEventListener("click", async () => {
    if (!window.confirm("Delete “" + reference.title + "” from the archive? This cannot be undone.")) return;
    form.inert = true;
    try {
      const { error } = await supabaseRpc("editor_delete", {
        p_id: referenceId, p_token: token
      });
      if (error) throw error;
      window.location.replace("index.html");
    } catch (error) {
      setSubmitStatus(status, error.message);
    } finally {
      form.inert = false;
    }
  });

  if (duplicateButton) {
    duplicateButton.addEventListener("click", () => {
      duplicateEditedReference(form, status);
    });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!createSupabaseClient()) {
      setSubmitStatus(status, "Supabase is not configured yet.");
      return;
    }

    const formData = new FormData(form);
    const newTagsByCategory = getNewSubmitTagsByCategory();
    const newTags = getNewTagValues(newTagsByCategory);
    const tags = [...new Set([...selectedSubmitTags, ...newTags])];

    const record = {
      id: referenceId,
      image: getFormValue(formData, "image"),
      source: getFormValue(formData, "source") || null,
      notes: getFormValue(formData, "notes"),
      title: buildSubmitTitle(formData),
      tags
    };

    if (!record.image || !record.title || record.tags.length === 0) {
      setSubmitStatus(status, "Please add an image, a title, and at least one tag.");
      return;
    }

    setSubmitStatus(status, "Saving changes...");

    const { error } = await saveWithImage(record, () => updateReference(record, newTagsByCategory, token));

    if (error) {
      console.error(error);
      setSubmitStatus(status, error.message || "Saving changes did not work. Please try again later.");
      return;
    }

    Object.assign(reference, record);
    document.getElementById("submitImage").value = record.image;
    setSubmitStatus(status, "Changes saved.");
  });
}

async function duplicateEditedReference(form, status) {
  if (!createSupabaseClient()) {
    setSubmitStatus(status, "Supabase is not configured yet.");
    return;
  }

  const formData = new FormData(form);
  const newTagsByCategory = getNewSubmitTagsByCategory();
  const newTags = getNewTagValues(newTagsByCategory);
  const tags = [...new Set([...selectedSubmitTags, ...newTags])];

  const record = {
    image: getFormValue(formData, "image"),
    source: getFormValue(formData, "source") || null,
    notes: getFormValue(formData, "notes"),
    title: buildDuplicateSubmitTitle(formData),
    tags,
    submitter_name: "alea",
    status: "approved"
  };

  if (!record.image || !record.title || record.tags.length === 0) {
    setSubmitStatus(status, "Please add an image, a title, and at least one tag.");
    return;
  }

  setSubmitStatus(status, "Duplicating entry...");

  const { error } = await saveWithImage(record, () => submitReference(record, newTagsByCategory));

  if (error) {
    console.error(error);
    setSubmitStatus(status, error.message || "Duplicating did not work. Please try again later.");
    return;
  }

  items.unshift(normalizeReferenceItem(record));
  setSubmitStatus(status, "Entry duplicated. It will appear twice on the main page.");
}

function getEditorToken() {
  try {
    return sessionStorage.getItem(EDITOR_SESSION);
  } catch (error) {
    console.warn("Could not read edit code.", error);
    return null;
  }
}

function fillEditForm(reference) {
  const titleParts = splitReferenceTitle(reference.title);

  document.getElementById("submitImage").value = reference.image || "";
  document.getElementById("submitNotes").value = reference.notes || "";
  document.getElementById("submitSource").value = reference.source || "";
  document.getElementById("submitTitleAuthor").value = titleParts.author;
  document.getElementById("submitTitleProject").value = titleParts.project;

  selectedSubmitTags = new Set(normalizeTagList(reference.tags));

  document.querySelectorAll("#submitTagGroups button").forEach(button => {
    button.classList.toggle("selected", selectedSubmitTags.has(button.dataset.tag));
  });
}

async function submitReference(record, newTagsByCategory) {
  const hasNewTags = getNewTagValues(newTagsByCategory).length > 0;

  const { error: rpcError } = await supabaseRpc(record.notes ? "submit_reference_notes" : "submit_reference", {
    ...(record.notes ? { p_notes: record.notes } : {}),
    p_image: record.image,
    p_source: record.source,
    p_title: record.title,
    p_tags: record.tags,
    p_submitter_name: record.submitter_name,
    p_new_tags: newTagsByCategory
  });

  if (!rpcError) {
    mergeNewTagsIntoLocalGroups(newTagsByCategory);
    return { error: null };
  }

  console.warn("submit_reference RPC failed.", rpcError);

  if (record.notes) return { error: rpcError };
  delete record.notes;
  if (hasNewTags) {
    return {
      error: new Error("New tags could not be saved in Supabase. Please run supabase-schema.sql again.")
    };
  }

  return supabaseInsert("references", record);
}

async function updateReference(record, newTagsByCategory, token) {
  const { error } = await supabaseRpc("editor_update", {
    p_notes: record.notes,
    p_id: record.id,
    p_token: token,
    p_image: record.image,
    p_source: record.source,
    p_title: record.title,
    p_tags: record.tags,
    p_new_tags: newTagsByCategory
  });

  if (!error) {
    mergeNewTagsIntoLocalGroups(newTagsByCategory);
  }

  return { error };
}

function createSubmitTagSelector() {
  const wrapper = document.getElementById("submitTagGroups");
  if (!wrapper) return;

  wrapper.innerHTML = "";

  getVisibleTagGroupNames().forEach(groupName => {
    const groupData = groupName === LOCATION_GROUP ? getLocationSections() : tagGroups[groupName];
    const group = document.createElement("div");
    group.className = "submit-tag-group";

    const title = document.createElement("h2");
    title.textContent = getCategoryLabel(groupName);
    group.appendChild(title);

    const buttons = document.createElement("div");
    buttons.className = "submit-tag-buttons";

    const sections = groupName === LOCATION_GROUP ? groupData : [flattenTags(groupData)];

    sections.forEach((section, index) => {
      const tags = [...new Set(section)].sort((a, b) =>
        a.localeCompare(b, "en", { sensitivity: "base" })
      );

      tags.forEach(tag => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.tag = tag;
        button.textContent = tag;
        button.classList.toggle("selected", selectedSubmitTags.has(tag));

        button.addEventListener("click", () => {
          if (selectedSubmitTags.has(tag)) {
            selectedSubmitTags.delete(tag);
            button.classList.remove("selected");
          } else {
            selectedSubmitTags.add(tag);
            button.classList.add("selected");
          }
        });

        buttons.appendChild(button);
      });

      if (groupName === LOCATION_GROUP && index < sections.length - 1) {
        const spacer = document.createElement("div");
        spacer.className = "tag-spacer";
        buttons.appendChild(spacer);
      }
    });

    group.appendChild(buttons);
    wrapper.appendChild(group);
  });

  if (wrapper.children.length === 0) {
    wrapper.textContent = "No tag groups available yet.";
  }
}

function selectSubmitTag(tag) {
  tag = cleanTag(tag);
  selectedSubmitTags.add(tag);

  document.querySelectorAll("#submitTagGroups button").forEach(button => {
    if (button.dataset.tag !== tag) return;
    button.classList.add("selected");
  });
}

function initNewSubmitTags() {
  const addButton = document.getElementById("addSubmitTagRow");
  if (!addButton) return;

  addButton.addEventListener("click", () => {
    addNewSubmitTagRow();
  });

  resetNewSubmitTags();
}

function resetNewSubmitTags() {
  const wrapper = document.getElementById("newSubmitTagRows");
  if (!wrapper) return;

  document.querySelectorAll('datalist[id^="newSubmitTagSuggestions-"]').forEach(datalist => {
    datalist.remove();
  });

  wrapper.innerHTML = "";
  addNewSubmitTagRow();
}

function addNewSubmitTagRow() {
  const wrapper = document.getElementById("newSubmitTagRows");
  if (!wrapper) return;

  const row = document.createElement("div");
  row.className = "new-submit-tag-row";

  const input = document.createElement("input");
  input.className = "newSubmitTagInput";
  input.placeholder = "new-tag";
  input.setAttribute("autocomplete", "off");

  const select = document.createElement("select");
  select.className = "newSubmitTagCategory";
  select.required = true;

  getSubmitCategoryOptions().forEach(({ value, label }) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  });

  if (select.options.length === 0) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No categories";
    select.appendChild(option);
  }

  select.addEventListener("change", () => {
    updateNewSubmitTagPlaceholder(input, select);
    updateNewSubmitTagDatalist(input, select);
  });

  updateNewSubmitTagPlaceholder(input, select);
  updateNewSubmitTagDatalist(input, select);

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.textContent = "Remove";
  removeButton.addEventListener("click", () => row.remove());

  row.appendChild(input);
  row.appendChild(select);
  row.appendChild(removeButton);
  wrapper.appendChild(row);
}

function initSubmitFieldSuggestions() {
  setInputDatalist("submitSource", "submitSourceSuggestions", getUniqueItemValues(item => item.source));

  const titleParts = items.map(item => splitReferenceTitle(item.title));
  setInputDatalist("submitTitleAuthor", "submitAuthorSuggestions", getTitleAuthorSuggestions(titleParts));
  setInputDatalist("submitTitleProject", "submitProjectSuggestions", getUniqueValues(
    titleParts.map(part => part.project)
  ));
}

function setInputDatalist(inputId, datalistId, values) {
  const input = document.getElementById(inputId);
  if (!input) return;

  setElementDatalist(input, datalistId, values);
}

function setElementDatalist(input, datalistId, values) {
  const datalist = getOrCreateDatalist(datalistId);
  datalist.innerHTML = "";

  getUniqueValues(values).slice(0, 250).forEach(value => {
    const option = document.createElement("option");
    option.value = value;
    datalist.appendChild(option);
  });

  input.setAttribute("list", datalistId);
}

function getOrCreateDatalist(id) {
  let datalist = document.getElementById(id);

  if (!datalist) {
    datalist = document.createElement("datalist");
    datalist.id = id;
    document.body.appendChild(datalist);
  }

  return datalist;
}

function getUniqueItemValues(getter) {
  return getUniqueValues(items.map(item => getter(item)));
}

function getUniqueValues(values) {
  return [...new Set((values || []).map(value => String(value || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
}

function getTitleAuthorSuggestions(titleParts) {
  const authorTagSet = new Set(normalizeTagList(tagGroups.Author));
  return getUniqueValues(titleParts.map(part => normalizeTitleAuthorName(part.author, authorTagSet)));
}

function normalizeTitleAuthorName(name, authorTagSet) {
  const cleanName = String(name || "").trim();
  if (!cleanName || /^https?:\/\//i.test(cleanName)) return "";

  const parts = cleanName.split(/\s+/);
  const lastPart = parts[parts.length - 1].toLowerCase();

  if (parts.length === 2 && authorTagSet && authorTagSet.has(cleanTag(cleanName)) && TITLE_FIRST_NAME_HINTS.has(lastPart)) {
    return `${parts[1]} ${parts[0]}`;
  }

  return cleanName;
}

function updateNewSubmitTagDatalist(input, select) {
  if (!input || !select) return;

  const datalistId = `newSubmitTagSuggestions-${Math.random().toString(36).slice(2)}`;
  const previousDatalistId = input.getAttribute("list");
  const previousDatalist = previousDatalistId ? document.getElementById(previousDatalistId) : null;
  const category = parseSubmitCategoryValue(select.value);
  const existingTags = listIncludes(LOCATION_SUBGROUPS, category)
    ? [...flattenTags(tagGroups[LOCATION_GROUP]), ...flattenTags(tagGroups[category])]
    : flattenTags(tagGroups[category]);

  if (previousDatalist && previousDatalist.id.startsWith("newSubmitTagSuggestions-")) {
    previousDatalist.remove();
  }

  setElementDatalist(input, datalistId, existingTags);
}

function updateNewSubmitTagPlaceholder(input, select) {
  if (parseSubmitCategoryValue(select.value) === "Author") {
    input.placeholder = "surname given name";
    return;
  }

  input.placeholder = "new-tag";
}

function getSubmitCategoryOptions() {
  const options = [];

  getVisibleTagGroupNames().forEach(category => {
    if (category !== LOCATION_GROUP) {
      options.push({ value: category, label: getCategoryLabel(category) });
      return;
    }

    options.push(
      { value: LOCATION_COUNTRY_GROUP, label: LOCATION_COUNTRY_GROUP },
      { value: LOCATION_CITY_GROUP, label: LOCATION_CITY_GROUP },
      { value: LOCATION_LANDSCAPE_GROUP, label: LOCATION_LANDSCAPE_GROUP }
    );
  });

  return options.sort((a, b) => Number(a.value === "Discipline") - Number(b.value === "Discipline"));
}

function parseSubmitCategoryValue(value) {
  return listIncludes(LOCATION_SUBGROUPS, value) ? value : value;
}

function getNewSubmitTagsByCategory() {
  const newTagsByCategory = {};

  document.querySelectorAll(".new-submit-tag-row").forEach(row => {
    const input = row.querySelector(".newSubmitTagInput");
    const select = row.querySelector(".newSubmitTagCategory");
    if (!input || !select) return;

    const tag = cleanTag(input.value);

    if (!tag) return;

    const category = parseSubmitCategoryValue(select.value);
    const existingTags = listIncludes(LOCATION_SUBGROUPS, category)
      ? [...flattenTags(tagGroups[LOCATION_GROUP]), ...flattenTags(tagGroups[category])]
      : flattenTags(tagGroups[category]);

    if (listIncludes(existingTags, tag)) {
      selectedSubmitTags.add(tag);
      return;
    }

    if (!newTagsByCategory[category]) {
      newTagsByCategory[category] = [];
    }

    if (!listIncludes(newTagsByCategory[category], tag)) {
      newTagsByCategory[category].push(tag);
    }
  });

  return newTagsByCategory;
}

function mergeNewTagsIntoLocalGroups(newTagsByCategory) {
  Object.entries(newTagsByCategory).forEach(([category, tags]) => {
    const existingTags = flattenTags(tagGroups[category]);
    tagGroups[category] = [...new Set([...existingTags, ...tags])].sort((a, b) =>
      a.localeCompare(b, "en", { sensitivity: "base" })
    );
  });

  tagGroups = organizeTagGroups(tagGroups);
  createSubmitTagSelector();
}

function parseTags(value) {
  return String(value || "")
    .split(",")
    .map(tag => cleanTag(tag))
    .filter(Boolean)
    .filter((tag, index, tags) => tags.indexOf(tag) === index);
}

function getFormValue(formData, key) {
  return String(formData.get(key) || "").trim();
}

function isAutoApprovedSubmitter(name) {
  const normalizedName = String(name || "").trim().toLowerCase();
  return normalizedName === "alea"
    || normalizedName === "si jonathan trouvait ça, ce serait ouf.";
}

function buildSubmitTitle(formData) {
  const author = getFormValue(formData, "title_author");
  const project = getFormValue(formData, "title_project");

  return [author, project].filter(Boolean).join("  —  ");
}

function buildDuplicateSubmitTitle(formData) {
  const author = getFormValue(formData, "title_author");
  const project = getFormValue(formData, "title_project");
  const image = getFormValue(formData, "image");
  const source = getFormValue(formData, "source");
  const baseProject = project.replace(/\s+(?:kopie|copy)\d+$/i, "").trim() || project;
  const existingTitles = items
    .filter(item => String(item.image || "") === image)
    .filter(item => String(item.source || "") === source)
    .map(item => item.title);

  for (let index = 1; index < 1000; index += 1) {
    const duplicateTitle = [author, `${baseProject} copy${index}`].filter(Boolean).join("  —  ");

    if (!listIncludes(existingTitles, duplicateTitle)) {
      return duplicateTitle;
    }
  }

  return [author, `${baseProject} copy${Date.now()}`].filter(Boolean).join("  —  ");
}

function splitReferenceTitle(title) {
  const parts = String(title || "").split(/\s+—\s+/);

  return {
    author: parts[0] || "",
    project: parts.slice(1).join(" — ") || ""
  };
}

function cleanTag(tag) {
  return tag
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function setSubmitStatus(element, message) {
  if (!element) return;
  element.textContent = message;
}

function updatePrintTags() {
  const el = document.getElementById("printTags");
  if (!el) return;

  if (activeTags.length === 0) {
    el.textContent = "All references";
  } else {
    el.textContent = activeTags.join(", ");
  }
}

/* =========================
   5. GENERATE BUTTONS
========================= */

function generateButtons() {
  const groups = document.querySelectorAll(".filter-group");

  groups.forEach(group => {
    const groupName = group.dataset.group;
    const container = group.querySelector(".buttons");

    if (!container) return;
    if (!tagGroups[groupName]) return;

    container.innerHTML = "";

    const groupData = tagGroups[groupName];

    if (groupName === "Location" && Array.isArray(groupData[0])) {
      groupData.forEach((section, index) => {
        const sortedTags = [...section].sort((a, b) =>
          a.localeCompare(b, "en", { sensitivity: "base" })
        );

        sortedTags.forEach(tag => {
          createButton(tag, container);
        });

        if (index < groupData.length - 1) {
          const spacer = document.createElement("div");
          spacer.className = "tag-spacer";
          container.appendChild(spacer);
        }
      });

      return;
    }

    const sortedTags = [...flattenTags(groupData)].sort((a, b) =>
      a.localeCompare(b, "en", { sensitivity: "base" })
    );

    sortedTags.forEach(tag => {
      createButton(tag, container);
    });
  });
}

function createButton(tag, container) {
  const button = document.createElement("button");
  button.dataset.tag = tag;
  button.textContent = tag;
  container.appendChild(button);
}

function selectFilterTag(tag) {
  tag = cleanTag(tag);

  if (!listIncludes(activeTags, tag)) {
    activeTags.push(tag);
  }

  const filters = document.querySelector(".filters");
  if (filters) {
    filters.classList.add("open");
  }

  document.querySelectorAll(".filters button").forEach(button => {
    if (button.dataset.tag !== tag) return;
    button.classList.add("selected");

    const group = button.parentElement ? button.parentElement.closest(".filter-group") : null;
    if (group) {
      group.classList.add("pinned");
    }
  });

  filterImages();
}


/* =========================
   6. FILTER CLICK
========================= */

document.addEventListener("click", (e) => {
  if (!e.target.matches(".filters button")) return;

  const button = e.target;
  const tag = button.dataset.tag;
  if (!tag) return;

  if (listIncludes(activeTags, tag)) {
    activeTags = activeTags.filter(t => t !== tag);
    button.classList.remove("selected");
  } else {
    activeTags.push(tag);
    button.classList.add("selected");
  }

  filterImages();
});

function resetFilters() {
  activeTags = [];
  currentMatches = [];
  currentIndex = 0;

  document.querySelectorAll(".filters button.selected").forEach(button => {
    button.classList.remove("selected");
  });

  document.querySelectorAll(".filter-group.pinned").forEach(group => {
    group.classList.remove("pinned");
  });

  if (images) {
    images.forEach(img => {
      img.classList.remove("dim");
    });
  }

  updateImageCount(items.length);
  updatePrintTags();
  updateFilterActionVisibility();
}


/* =========================
   7. FILTER IMAGES
========================= */

function filterImages() {
  currentMatches = [];

  images.forEach(img => {
    const tags = img.dataset.tags
      .split(" ")
      .map(tag => cleanTag(tag))
      .filter(Boolean);
    const match = activeTags.every(tag => listIncludes(tags, tag));

    if (activeTags.length === 0) {
      img.classList.remove("dim");
      return;
    }

    if (match) {
      img.classList.remove("dim");
      currentMatches.push(img);
    } else {
      img.classList.add("dim");
    }
  });

  updateImageCount(
    activeTags.length === 0 ? items.length : currentMatches.length
  );

  updatePrintTags();
  updateFilterActionVisibility();
}

function updateFilterActionVisibility() {
  const hasActiveTags = activeTags.length > 0;

  const clearFilters = document.getElementById("clearFilters");
  const pdfButtonElement = document.getElementById("pdfButton");

  if (clearFilters) {
    clearFilters.classList.toggle("visible", hasActiveTags);
  }

  if (pdfButtonElement) {
    pdfButtonElement.classList.toggle("visible", hasActiveTags);
  }
}


/* =========================
   8. SCROLL TO MATCH
========================= */

function scrollToCurrent() {
  const el = currentMatches[currentIndex];
  if (!el) return;

  el.scrollIntoView({
    behavior: "smooth",
    block: "center"
  });
}



/* =========================
   9. MORE / LESS FILTERS
========================= */

function updateImageCount(count) {
  const el = document.getElementById("imageCount");
  if (!el) return;

  const label = count === 1 ? "reference" : "references";

  el.textContent = activeTags.length === 0
    ? `Filter ${count} ${label}`
    : `${count} ${label} found`;
}

const pdfButton = document.getElementById("pdfButton");

function getPdfFileName() {
  if (activeTags.length === 0) {
    return "references";
  }

  const filterName = activeTags
    .map(tag => tag.toLowerCase())
    .map(tag => tag.replace(/\s+/g, "-"))
    .map(tag => tag.replace(/[^a-z0-9-]/g, ""))
    .join("-");

  return `references_${filterName}`;
}

function getPrintableItems() {
  if (activeTags.length === 0) {
    return items;
  }

  return items.filter(item => {
    const tags = normalizeTagList(item.tags);
    return activeTags.every(tag => listIncludes(tags, tag));
  });
}

function buildPrintPages() {
  const wrapper = document.getElementById("printPages");
  if (!wrapper) return;

  wrapper.innerHTML = "";

  const printableItems = getPrintableItems();

  for (let i = 0; i < printableItems.length; i += 6) {
    const page = document.createElement("section");
    page.className = "print-page";
    const pageItems = printableItems.slice(i, i + 6);

    const tags = document.createElement("p");
    tags.className = "print-page-tags";
    tags.textContent = activeTags.length ? activeTags.join(", ") : "all references";

    const grid = document.createElement("div");
    grid.className = "print-grid";

    pageItems.forEach(item => {
      const card = document.createElement("article");
      card.className = "print-card";

      const image = document.createElement("img");
      setReferenceImage(image, item);
      image.alt = item.title;

      const title = document.createElement("p");
      title.textContent = item.title;

      card.appendChild(image);
      card.appendChild(title);
      grid.appendChild(card);
    });

    page.appendChild(tags);
    page.appendChild(grid);
    wrapper.appendChild(page);
  }
}

if (pdfButton) {
  pdfButton.addEventListener("click", () => {
    const oldTitle = document.title;

    document.title = getPdfFileName();
    buildPrintPages();

    setTimeout(() => {
      window.print();

      setTimeout(() => {
        document.getElementById("printPages").innerHTML = "";
        document.title = oldTitle;
      }, 1000);
    }, 100);
  });
}
