import { convertUnits, createDxf, simplifyPath, skeletonize, traceSkeleton } from "./geometry.mjs";

const $ = (selector) => document.querySelector(selector);
const canvas = $("#drawingCanvas");
const context = canvas.getContext("2d");
const wrap = $("#canvasWrap");
const input = $("#imageInput");
const toast = $("#toast");
const thresholdInput = $("#threshold");
const thresholdValue = $("#thresholdValue");
const minLengthInput = $("#minLength");
const exportButton = $("#exportButton");
const vectorizeButton = $("#vectorizeButton");
const layerSelect = $("#layerSelect");
const referenceLength = $("#referenceLength");
const unitSelect = $("#unitSelect");

const layerColors = {
  AUTO: "#ef786e",
  RECZNE: "#5ce0c3",
  "KONSTRUKCJA": "#b9c9e8",
  URZADZENIA: "#70a9ff",
  "KAMERY": "#ffac54",
  "TERMOWIZJA": "#39d5e0",
};

let image = null;
let imageName = "";
let zoom = 1;
let offsetX = 0;
let offsetY = 0;
let pixelRatio = 1;
let tool = "pan";
let points = [];
let entities = [];
let selectedEntity = -1;
let calibrationPixelsPerUnit = 1;
let calibrationPixelDistance = 0;
let calibrationUnit = Number(unitSelect.value);
let calibrated = false;
let isPanning = false;
let spacePressed = false;
let lastPointer = null;
let toastTimer = 0;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3200);
}

function setTool(nextTool) {
  tool = nextTool;
  points = [];
  document.querySelectorAll(".tool-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.tool === tool);
  });
  wrap.dataset.tool = tool;
  const hints = {
    pan: "Kółko myszy: zoom · spacja + przeciągnięcie: przesuwanie",
    select: "Kliknij element, aby go zaznaczyć. Delete usuwa zaznaczony element.",
    line: "Kliknij punkt początkowy i końcowy odcinka.",
    polyline: "Klikaj kolejne punkty. Enter kończy polilinię, Escape anuluje.",
    rectangle: "Kliknij dwa przeciwległe narożniki prostokąta.",
    circle: "Kliknij środek i punkt na obwodzie okręgu.",
    calibrate: "Wskaż dwa punkty o znanej odległości na rysunku.",
  };
  $("#toolHint").textContent = hints[tool];
  render();
}

function resizeCanvas() {
  const rect = wrap.getBoundingClientRect();
  pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(rect.width * pixelRatio));
  canvas.height = Math.max(1, Math.round(rect.height * pixelRatio));
  render();
}

function fitImage() {
  if (!image) return;
  const rect = wrap.getBoundingClientRect();
  const inset = 36;
  zoom = Math.min((rect.width - inset * 2) / image.naturalWidth, (rect.height - inset * 2) / image.naturalHeight);
  zoom = Math.max(0.02, Math.min(zoom, 5));
  offsetX = (rect.width - image.naturalWidth * zoom) / 2;
  offsetY = (rect.height - image.naturalHeight * zoom) / 2;
  render();
}

function updateCounts() {
  const count = entities.length;
  const lastTwoDigits = count % 100;
  const noun = count === 1 ? "element" : count % 10 >= 2 && count % 10 <= 4 && (lastTwoDigits < 12 || lastTwoDigits > 14) ? "elementy" : "elementów";
  $("#entityCount").textContent = `${count} ${noun}`;
  $("#undoButton").disabled = !count;
  $("#deleteButton").disabled = selectedEntity < 0;
  exportButton.disabled = !image || !count;
}

function renderEntity(entity, index) {
  if (!entity.points.length) return;
  context.beginPath();
  context.strokeStyle = index === selectedEntity ? "#ffffff" : (layerColors[entity.layer] ?? "#5ce0c3");
  context.lineWidth = (index === selectedEntity ? 2 : 1.15) / zoom;
  context.setLineDash(entity.layer === "AUTO" ? [] : []);

  if (entity.type === "circle") {
    const [center, edge] = entity.points;
    context.arc(center[0], center[1], Math.hypot(edge[0] - center[0], edge[1] - center[1]), 0, Math.PI * 2);
  } else {
    context.moveTo(entity.points[0][0], entity.points[0][1]);
    for (let i = 1; i < entity.points.length; i += 1) {
      context.lineTo(entity.points[i][0], entity.points[i][1]);
    }
    if (entity.closed || entity.type === "rectangle") context.closePath();
  }
  context.stroke();
}

function render() {
  const rect = canvas.getBoundingClientRect();
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, rect.width, rect.height);
  context.setTransform(pixelRatio * zoom, 0, 0, pixelRatio * zoom, pixelRatio * offsetX, pixelRatio * offsetY);

  if (image) {
    context.globalAlpha = 0.88;
    context.drawImage(image, 0, 0);
    context.globalAlpha = 1;
  }
  entities.forEach(renderEntity);
  if (points.length && image) {
    context.beginPath();
    context.strokeStyle = "#56dfc2";
    context.fillStyle = "#56dfc2";
    context.lineWidth = 1 / zoom;
    context.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) context.lineTo(points[i][0], points[i][1]);
    if (tool === "rectangle" && points.length === 2) {
      context.strokeRect(points[0][0], points[0][1], points[1][0] - points[0][0], points[1][1] - points[0][1]);
    } else if (tool === "circle" && points.length === 2) {
      context.beginPath();
      context.arc(points[0][0], points[0][1], Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]), 0, Math.PI * 2);
      context.stroke();
    } else {
      context.stroke();
      for (const point of points) {
        context.beginPath();
        context.arc(point[0], point[1], 3 / zoom, 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  $("#zoomValue").textContent = `${Math.round(zoom * 100)}%`;
  updateCounts();
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return [(event.clientX - rect.left - offsetX) / zoom, (event.clientY - rect.top - offsetY) / zoom];
}

function distanceToSegment(point, start, end) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = dx * dx + dy * dy;
  const projection = length ? Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length)) : 0;
  return Math.hypot(point[0] - start[0] - projection * dx, point[1] - start[1] - projection * dy);
}

function entityDistance(entity, point) {
  if (entity.type === "circle") {
    const [center, edge] = entity.points;
    return Math.abs(Math.hypot(point[0] - center[0], point[1] - center[1]) - Math.hypot(edge[0] - center[0], edge[1] - center[1]));
  }
  let distance = Infinity;
  for (let i = 1; i < entity.points.length; i += 1) {
    distance = Math.min(distance, distanceToSegment(point, entity.points[i - 1], entity.points[i]));
  }
  if ((entity.closed || entity.type === "rectangle") && entity.points.length > 2) {
    distance = Math.min(distance, distanceToSegment(point, entity.points.at(-1), entity.points[0]));
  }
  return distance;
}

function selectAt(point) {
  const tolerance = 9 / zoom;
  let closest = -1;
  let minDistance = tolerance;
  entities.forEach((entity, index) => {
    const distance = entityDistance(entity, point);
    if (distance <= minDistance) {
      closest = index;
      minDistance = distance;
    }
  });
  selectedEntity = closest;
  render();
}

function addEntity(type, entityPoints, closed = false, layer = layerSelect.value) {
  entities.push({ type, points: entityPoints, closed, layer });
  selectedEntity = entities.length - 1;
  render();
}

function finishPolyline() {
  if (points.length >= 2) addEntity("polyline", points.slice());
  points = [];
  render();
}

function updateScaleStatus() {
  const status = $("#scaleStatus");
  status.classList.toggle("calibrated", calibrated);
  status.textContent = calibrated
    ? `Skala ustawiona · 1 ${unitSelect.selectedOptions[0].textContent} = ${calibrationPixelsPerUnit.toFixed(3)} px`
    : "Skala nieustawiona · eksport w pikselach";
}

function handleCanvasClick(point) {
  if (tool === "select") {
    selectAt(point);
    return;
  }
  if (tool === "pan") return;
  if (tool === "calibrate") {
    points.push(point);
    if (points.length === 2) {
      const length = Number(referenceLength.value);
      if (!Number.isFinite(length) || length <= 0) {
        points = [];
        showToast("Podaj znaną odległość większą od zera.");
        render();
        return;
      }
      calibrationPixelDistance = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
      calibrationPixelsPerUnit = calibrationPixelDistance / length;
      calibrationUnit = Number(unitSelect.value);
      calibrated = true;
      points = [];
      updateScaleStatus();
      setTool("pan");
      showToast("Skala została ustawiona.");
    } else {
      render();
    }
    return;
  }

  if (tool === "line" || tool === "rectangle" || tool === "circle") {
    points.push(point);
    if (points.length === 2) {
      if (tool === "line") addEntity("line", points.slice());
      if (tool === "rectangle") {
        const [a, b] = points;
        addEntity("rectangle", [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]], true);
      }
      if (tool === "circle") addEntity("circle", points.slice());
      points = [];
    } else render();
    return;
  }

  if (tool === "polyline") {
    points.push(point);
    render();
  }
}

function startPan(event) {
  isPanning = true;
  lastPointer = [event.clientX, event.clientY];
  wrap.classList.add("is-panning");
  canvas.setPointerCapture(event.pointerId);
}

canvas.addEventListener("pointerdown", (event) => {
  if (!image) return;
  if (event.button === 1 || event.button === 2 || spacePressed || tool === "pan") {
    startPan(event);
    event.preventDefault();
    return;
  }
  if (event.button !== 0) return;
  const point = canvasPoint(event);
  if (tool === "polyline" && event.detail > 1 && points.length > 1) {
    finishPolyline();
    return;
  }
  handleCanvasClick(point);
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
  if (isPanning && lastPointer) {
    offsetX += event.clientX - lastPointer[0];
    offsetY += event.clientY - lastPointer[1];
    lastPointer = [event.clientX, event.clientY];
    render();
    return;
  }
  if (!image) return;
  const [x, y] = canvasPoint(event);
  $("#coordinates").textContent = `X: ${Math.round(x)} px  Y: ${Math.round(y)} px`;
});

function endPan() {
  isPanning = false;
  lastPointer = null;
  wrap.classList.remove("is-panning");
}
canvas.addEventListener("pointerup", endPan);
canvas.addEventListener("pointercancel", endPan);
canvas.addEventListener("contextmenu", (event) => event.preventDefault());

canvas.addEventListener("wheel", (event) => {
  if (!image) return;
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const mouseX = event.clientX - rect.left;
  const mouseY = event.clientY - rect.top;
  const imageX = (mouseX - offsetX) / zoom;
  const imageY = (mouseY - offsetY) / zoom;
  zoom = Math.max(0.03, Math.min(12, zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12)));
  offsetX = mouseX - imageX * zoom;
  offsetY = mouseY - imageY * zoom;
  render();
}, { passive: false });

function loadImage(file) {
  if (!file) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    showToast("Wybierz plik JPG, PNG lub WebP.");
    return;
  }
  if (file.size > 25 * 1024 * 1024) {
    showToast("Plik przekracza limit 25 MB.");
    return;
  }
  const objectUrl = URL.createObjectURL(file);
  const nextImage = new Image();
  nextImage.onload = () => {
    if (image?.src?.startsWith("blob:")) URL.revokeObjectURL(image.src);
    image = nextImage;
    imageName = file.name;
    entities = [];
    points = [];
    selectedEntity = -1;
    calibrated = false;
    calibrationPixelsPerUnit = 1;
    $("#emptyState").hidden = true;
    $("#fileStatus").textContent = `${file.name} · ${nextImage.naturalWidth} × ${nextImage.naturalHeight}`;
    $("#canvasStatus").textContent = "Rysunek gotowy do wektoryzacji";
    $(".live-dot").classList.add("ready");
    vectorizeButton.disabled = false;
    updateScaleStatus();
    fitImage();
    showToast("Rysunek wczytany. Ustaw skalę lub rozpocznij wektoryzację.");
  };
  nextImage.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    showToast("Nie udało się otworzyć tego obrazu.");
  };
  nextImage.src = objectUrl;
}

input.addEventListener("change", () => {
  loadImage(input.files?.[0]);
  input.value = "";
});
$("#emptyUploadButton").addEventListener("click", () => input.click());
$("#fitButton").addEventListener("click", fitImage);

const dropZone = $("#dropZone");
dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("drag-over");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("drag-over");
  loadImage(event.dataTransfer.files?.[0]);
});

thresholdInput.addEventListener("input", () => {
  thresholdValue.textContent = thresholdInput.value;
});

function imageToMask(sourceImage, threshold) {
  const maxDimension = 1800;
  const factor = Math.min(1, maxDimension / Math.max(sourceImage.naturalWidth, sourceImage.naturalHeight));
  const width = Math.max(1, Math.round(sourceImage.naturalWidth * factor));
  const height = Math.max(1, Math.round(sourceImage.naturalHeight * factor));
  const processingCanvas = document.createElement("canvas");
  processingCanvas.width = width;
  processingCanvas.height = height;
  const processingContext = processingCanvas.getContext("2d", { willReadFrequently: true });
  processingContext.fillStyle = "#fff";
  processingContext.fillRect(0, 0, width, height);
  processingContext.drawImage(sourceImage, 0, 0, width, height);
  const pixels = processingContext.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < mask.length; i += 1, p += 4) {
    const luminance = pixels[p] * 0.299 + pixels[p + 1] * 0.587 + pixels[p + 2] * 0.114;
    mask[i] = luminance < threshold ? 1 : 0;
  }
  return { mask, width, height, scaleX: sourceImage.naturalWidth / width, scaleY: sourceImage.naturalHeight / height };
}

vectorizeButton.addEventListener("click", async () => {
  if (!image) return;
  vectorizeButton.disabled = true;
  vectorizeButton.textContent = "Wektoryzowanie…";
  $("#canvasStatus").textContent = "Analiza linii — może chwilę potrwać";
  await new Promise((resolve) => window.setTimeout(resolve, 30));
  try {
    const raster = imageToMask(image, Number(thresholdInput.value));
    const skeleton = skeletonize(raster.mask, raster.width, raster.height);
    const paths = traceSkeleton(skeleton, raster.width, raster.height, Number(minLengthInput.value));
    entities = entities.filter((entity) => entity.layer !== "AUTO");
    const tolerance = Math.max(1, Math.min(raster.width, raster.height) / 900);
    for (const path of paths) {
      const simplified = simplifyPath(path, tolerance).map(([x, y]) => [x * raster.scaleX, y * raster.scaleY]);
      if (simplified.length >= 2) entities.push({ type: "polyline", points: simplified, layer: "AUTO" });
    }
    selectedEntity = -1;
    $("#canvasStatus").textContent = `Wykryto ${entities.filter((entity) => entity.layer === "AUTO").length} fragmentów`;
    render();
    showToast(`Wektoryzacja zakończona: ${entities.filter((entity) => entity.layer === "AUTO").length} fragmentów linii.`);
  } catch (error) {
    console.error(error);
    $("#canvasStatus").textContent = "Wektoryzacja nie powiodła się";
    showToast("Nie udało się zwektoryzować obrazu. Spróbuj zmienić próg wykrywania.");
  } finally {
    vectorizeButton.disabled = !image;
    vectorizeButton.textContent = "Wektoryzuj obraz";
  }
});

document.querySelectorAll(".tool-button").forEach((button) => {
  button.addEventListener("click", () => setTool(button.dataset.tool));
});
$("#undoButton").addEventListener("click", () => {
  if (!entities.length) return;
  entities.pop();
  selectedEntity = -1;
  render();
});
$("#deleteButton").addEventListener("click", () => {
  if (selectedEntity < 0) return;
  entities.splice(selectedEntity, 1);
  selectedEntity = -1;
  render();
});

document.addEventListener("keydown", (event) => {
  if (event.code === "Space" && !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) {
    spacePressed = true;
    event.preventDefault();
  }
  if (event.key === "Escape") {
    points = [];
    render();
    if (tool !== "pan") setTool("pan");
  }
  if (event.key === "Enter" && tool === "polyline") finishPolyline();
  if ((event.key === "Delete" || event.key === "Backspace") && selectedEntity >= 0) {
    entities.splice(selectedEntity, 1);
    selectedEntity = -1;
    render();
  }
});
document.addEventListener("keyup", (event) => {
  if (event.code === "Space") spacePressed = false;
});

unitSelect.addEventListener("change", () => {
  const nextUnit = Number(unitSelect.value);
  if (calibrated) {
    const previousLength = Number(referenceLength.value);
    try {
      referenceLength.value = convertUnits(previousLength, calibrationUnit, nextUnit).toString();
      calibrationPixelsPerUnit = calibrationPixelDistance / Number(referenceLength.value);
      calibrationUnit = nextUnit;
    } catch (error) {
      showToast(error.message);
      unitSelect.value = String(calibrationUnit);
    }
  }
  updateScaleStatus();
});
referenceLength.addEventListener("input", () => {
  const length = Number(referenceLength.value);
  if (!calibrated || !Number.isFinite(length) || length <= 0) return;
  calibrationPixelsPerUnit = calibrationPixelDistance / length;
  updateScaleStatus();
});
$("#exportButton").addEventListener("click", () => {
  if (!image || !entities.length) return;
  const units = calibrated ? Number(unitSelect.value) : 0;
  const pixelsPerUnit = calibrated ? calibrationPixelsPerUnit : 1;
  let dxf;
  try {
    dxf = createDxf(entities, image.naturalHeight, pixelsPerUnit, units);
  } catch (error) {
    showToast(`Nie można utworzyć DXF: ${error.message}`);
    return;
  }
  const blob = new Blob([dxf], { type: "application/dxf;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${imageName.replace(/\.[^.]+$/, "") || "rysunek"}.dxf`;
  anchor.click();
  URL.revokeObjectURL(url);
  showToast(calibrated ? "Plik DXF wyeksportowany ze skalą." : "DXF wyeksportowany w jednostkach pikselowych — ustaw skalę dla wymiarów.");
});

window.addEventListener("resize", resizeCanvas);
resizeCanvas();
updateCounts();
