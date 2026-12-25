const SHEET_ID = ""; // Opcional: deja vacío si está vinculado a la hoja
const CARPETA_FOTOS_ID = "15pX0y5EiE1-3hQFoYS0cnFGbJDi1IYED"; // Carpeta de Drive para fotos de mantenimiento

function obtenerSpreadsheet_() {
  return SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

function validarAutorizacion_(ss, data, soloAdmin) {
  const usuario = String((data && data.authUsuario) || "").trim().toLowerCase();
  const pin = String((data && data.authPin) || "").trim();
  if (!usuario || !pin) {
    // Compatibilidad si se invoca directamente desde Apps Script sin auth
    if (data && data._skipAuth) return { ok: true };
    return { ok: false, error: "Autenticación requerida" };
  }
  const usuarios = leerHojaComoObjetos_(ss, "Usuarios");
  const usr = usuarios.find(function(u) {
    return String(u.usuario || "").trim().toLowerCase() === usuario &&
      String(u.pin || "").trim() === pin &&
      String(u.activo || "SI").trim().toUpperCase() !== "NO";
  });
  if (!usr) return { ok: false, error: "Credenciales inválidas o usuario inactivo" };
  if (soloAdmin && String(usr.rol || "").trim().toUpperCase() !== "ADMIN") {
    return { ok: false, error: "Permisos insuficientes (se requiere ADMIN)" };
  }
  return { ok: true, usuario: usr };
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (params.payload) {
      const result = procesarAccionPost(JSON.parse(params.payload));
      return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
    }

    const ss = obtenerSpreadsheet_();
    const equipos = leerHojaComoObjetos_(ss, "Equipos");
    const servicios = leerHojaComoObjetos_(ss, "Servicios");
    const usuarios = leerHojaComoObjetos_(ss, "Usuarios");
    const partesCatalogo = leerHojaComoObjetos_(ss, "Partes_Catalogo");
    const equipoPartes = leerHojaComoObjetos_(ss, "Equipo_Partes");

    const serviciosNorm = servicios.map(function(s) {
      const fotosRaw = s.fotos_urls || s.fotosUrls || s.fotos || "";
      const fotosUrls = String(fotosRaw).split(/[\n,|]+/).map(function(u) { return u.trim(); }).filter(Boolean);
      return Object.assign({}, s, {
        idServicio: s.idServicio || s.id_servicio || s.id || "",
        codigo: s.codigo || "",
        equipo: s.equipo || "",
        motivoOSrvicio: s.motivoOSrvicio || s.motivo_o_servicio || s.motivo || "",
        fechaServicio: s.fechaServicio || s.fecha_servicio || "",
        proximaActividad: s.proximaActividad || s.proxima_actividad || "",
        fechaProximaActividad: s.fechaProximaActividad || s.fecha_proxima_actividad || "",
        observaciones: s.observaciones || "",
        usuario: s.usuario || "",
        prioridad: s.prioridad || "",
        descripcion: s.descripcion || "",
        fotosUrls: fotosUrls
      });
    });

    const partesCatalogoNorm = partesCatalogo.map(function(p) {
      return Object.assign({}, p, {
        idParte: String(p.idParte || p.id_parte || p.codigo || "").trim(),
        nombre: String(p.nombre || p.nombre_parte || p.descripcion || "").trim(),
        activo: String(p.activo || "SI").trim() || "SI"
      });
    });

    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      equipos: equipos,
      servicios: serviciosNorm,
      usuarios: usuarios,
      partesCatalogo: partesCatalogoNorm,
      equipoPartes: equipoPartes
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message || String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const result = procesarAccionPost(JSON.parse(raw));
    return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message || String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function procesarAccionPost(data) {
  const ss = obtenerSpreadsheet_();
  const action = (data && data.action) || "";

  const accionesAdmin = [
    "editarServicio", "eliminarServicio", "guardarEquipo", "editarEquipo",
    "guardarUsuario", "guardarParteCatalogo", "eliminarParteCatalogo"
  ];
  const accionesAuth = accionesAdmin.concat([
    "guardarServicio", "asignarRepuestoEquipo", "editarRepuestoEquipo",
    "eliminarRepuestoEquipo", "enviarResumenHistorialCorreo", "adjuntarFotosServicio"
  ]);

  if (accionesAuth.indexOf(action) !== -1) {
    const auth = validarAutorizacion_(ss, data, accionesAdmin.indexOf(action) !== -1);
    if (!auth.ok) return auth;
  }

  if (action === "guardarServicio") return manejarGuardarServicio(ss, data);
  if (action === "editarServicio") return manejarEditarServicio(ss, data);
  if (action === "eliminarServicio") return manejarEliminarServicio(ss, data);
  if (action === "guardarEquipo" || action === "editarEquipo") return manejarGuardarEquipo(ss, data, action === "editarEquipo");
  if (action === "guardarUsuario") return manejarGuardarUsuario(ss, data);
  if (action === "guardarParteCatalogo") return manejarGuardarParteCatalogo(ss, data);
  if (action === "eliminarParteCatalogo") return manejarEliminarParteCatalogo(ss, data);
  if (action === "asignarRepuestoEquipo") return manejarAsignarRepuestoEquipo(ss, data);
  if (action === "editarRepuestoEquipo") return manejarEditarRepuestoEquipo(ss, data);
  if (action === "eliminarRepuestoEquipo") return manejarEliminarRepuestoEquipo(ss, data);
  if (action === "enviarResumenHistorialCorreo") return manejarEnviarResumenHistorialCorreo(ss, data);
  if (action === "adjuntarFotosServicio") return manejarAdjuntarFotosServicio(ss, data);
  return { ok: false, error: "Acción no reconocida: " + action };
}

function manejarGuardarServicio(ss, data) {
  const eq = data.equipo || {};
  const srv = data.servicio || {};
  const fotos = Array.isArray(data.fotos) ? data.fotos : [];
  const urlsSubidas = subirFotosADrive_(fotos, eq.codigo || "EQ", srv.fechaServicio || "");
  const fotosTexto = urlsSubidas.join(" | ");

  const hojaSrv = obtenerOCrearHoja_(ss, "Servicios", [
    "idServicio", "codigo", "equipo", "motivoOSrvicio", "fechaServicio",
    "proximaActividad", "fechaProximaActividad", "observaciones", "usuario",
    "prioridad", "descripcion", "fotos_urls"
  ]);

  const headers = hojaSrv.getRange(1, 1, 1, hojaSrv.getLastColumn()).getValues()[0];
  if (headers.indexOf("fotos_urls") === -1) {
    hojaSrv.getRange(1, headers.length + 1).setValue("fotos_urls");
    headers.push("fotos_urls");
  }

  const fila = headers.map(function(h) {
    if (h === "idServicio" || h === "id_servicio") return srv.idServicio || ("SRV-" + Date.now());
    if (h === "codigo") return srv.codigo || eq.codigo || "";
    if (h === "equipo") return srv.equipo || eq.equipo || "";
    if (h === "motivoOSrvicio" || h === "motivo_o_servicio") return srv.motivoOSrvicio || "";
    if (h === "fechaServicio" || h === "fecha_servicio") return srv.fechaServicio || "";
    if (h === "proximaActividad" || h === "proxima_actividad") return srv.proximaActividad || "";
    if (h === "fechaProximaActividad" || h === "fecha_proxima_actividad") return srv.fechaProximaActividad || "";
    if (h === "observaciones") return srv.observaciones || "";
    if (h === "usuario") return srv.usuario || "";
    if (h === "prioridad") return srv.prioridad || "";
    if (h === "descripcion") return srv.descripcion || "";
    if (h === "fotos_urls" || h === "fotosUrls" || h === "fotos") return fotosTexto;
    return srv[h] || "";
  });

  hojaSrv.appendRow(fila);
  actualizarEquipoEnHoja_(ss, eq);

  return {
    ok: true,
    message: urlsSubidas.length ? ("Servicio guardado con " + urlsSubidas.length + " foto(s)") : "Servicio guardado correctamente",
    fotosUrls: urlsSubidas
  };
}

function manejarAdjuntarFotosServicio(ss, data) {
  const fotos = Array.isArray(data.fotos) ? data.fotos : [];
  const urlsSubidas = subirFotosADrive_(fotos, data.codigo || "EQ", data.fechaServicio || "");
  if (!urlsSubidas.length) return { ok: true, fotosUrls: [] };

  const hoja = ss.getSheetByName("Servicios");
  if (!hoja) return { ok: false, error: "No existe la hoja Servicios" };
  const values = hoja.getDataRange().getValues();
  const headers = values[0];
  const idxId = headers.indexOf("idServicio");
  const idxFotos = headers.indexOf("fotos_urls");
  if (idxId === -1 || idxFotos === -1) return { ok: false, error: "Faltan columnas idServicio o fotos_urls" };

  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idxId]) === String(data.idServicio)) {
      const combinado = [String(values[r][idxFotos] || "").trim(), urlsSubidas.join(" | ")].filter(Boolean).join(" | ");
      hoja.getRange(r + 1, idxFotos + 1).setValue(combinado);
      return { ok: true, fotosUrls: urlsSubidas };
    }
  }
  return { ok: false, error: "Servicio no encontrado para adjuntar fotos" };
}

function subirFotosADrive_(fotos, codigoEquipo, fechaStr) {
  if (!fotos || !fotos.length) return [];
  if (!CARPETA_FOTOS_ID || CARPETA_FOTOS_ID.indexOf("REEMPLAZA_") === 0) {
    throw new Error("Configura CARPETA_FOTOS_ID en Código.gs para guardar las fotos en Google Drive.");
  }
  const carpetaBase = DriveApp.getFolderById(CARPETA_FOTOS_ID);
  const subNombre = String(codigoEquipo || "EQUIPO").replace(/[^\w\-]/g, "_");
  const carpetas = carpetaBase.getFoldersByName(subNombre);
  const carpetaEq = carpetas.hasNext() ? carpetas.next() : carpetaBase.createFolder(subNombre);

  const urls = [];
  for (let i = 0; i < fotos.length; i++) {
    const f = fotos[i];
    if (!f || !f.base64) continue;
    const bytes = Utilities.base64Decode(f.base64);
    const limpiaFecha = String(fechaStr || "").replace(/[^\w\-]/g, "_");
    const nombreArchivo = subNombre + "_" + (limpiaFecha ? limpiaFecha + "_" : "") + (i + 1) + ".jpg";
    const archivo = carpetaEq.createFile(Utilities.newBlob(bytes, "image/jpeg", nombreArchivo));
    try { archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (_) {}
    urls.push("https://lh3.googleusercontent.com/d/" + archivo.getId());
  }
  return urls;
}

function actualizarEquipoEnHoja_(ss, eq) {
  if (!eq || !eq.codigo) return;
  const hoja = ss.getSheetByName("Equipos");
  if (!hoja) return;
  const data = hoja.getDataRange().getValues();
  if (data.length < 2) return;
  const headers = data[0];
  const idxCodigo = headers.indexOf("codigo");
  if (idxCodigo === -1) return;

  for (let r = 1; r < data.length; r++) {
    if (String(data[r][idxCodigo]).trim().toLowerCase() === String(eq.codigo).trim().toLowerCase()) {
      for (let c = 0; c < headers.length; c++) {
        const h = headers[c];
        if (h !== "codigo" && Object.prototype.hasOwnProperty.call(eq, h)) {
          hoja.getRange(r + 1, c + 1).setValue(eq[h]);
        }
      }
      break;
    }
  }
}

function manejarEditarServicio(ss, data) {
  const srv = data.servicio || {};
  const hoja = ss.getSheetByName("Servicios");
  if (!hoja) return { ok: false, error: "No existe la hoja Servicios" };
  const values = hoja.getDataRange().getValues();
  const headers = values[0];
  const idxId = headers.indexOf("idServicio");
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idxId]) === String(srv.idServicio)) {
      for (let c = 0; c < headers.length; c++) {
        const h = headers[c];
        if (h !== "idServicio" && Object.prototype.hasOwnProperty.call(srv, h)) {
          hoja.getRange(r + 1, c + 1).setValue(srv[h]);
        }
      }
      return { ok: true, message: "Registro actualizado" };
    }
  }
  return { ok: false, error: "Registro no encontrado" };
}

function manejarEliminarServicio(ss, data) {
  const hoja = ss.getSheetByName("Servicios");
  if (!hoja) return { ok: false, error: "No existe la hoja Servicios" };
  const values = hoja.getDataRange().getValues();
  const idxId = values[0].indexOf("idServicio");
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idxId]) === String(data.idServicio)) {
      hoja.deleteRow(r + 1);
      return { ok: true, message: "Registro eliminado" };
    }
  }
  return { ok: false, error: "Registro no encontrado" };
}

function manejarGuardarEquipo(ss, data, esEdicion) {
  const eq = data.equipo || {};
  const hoja = ss.getSheetByName("Equipos");
  if (!hoja) return { ok: false, error: "No existe la hoja Equipos" };
  const values = hoja.getDataRange().getValues();
  const headers = values[0];
  const idxCodigo = headers.indexOf("codigo");

  if (esEdicion) {
    actualizarEquipoEnHoja_(ss, eq);
    return { ok: true, message: "Equipo actualizado" };
  }
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idxCodigo]).trim().toLowerCase() === String(eq.codigo).trim().toLowerCase()) {
      return { ok: false, error: "Ya existe un equipo con ese código" };
    }
  }
  hoja.appendRow(headers.map(function(h) { return eq[h] || ""; }));
  return { ok: true, message: "Equipo creado" };
}

function manejarGuardarUsuario(ss, data) {
  const u = data.usuarioObj || {};
  const hoja = ss.getSheetByName("Usuarios");
  if (!hoja) return { ok: false, error: "No existe la hoja Usuarios" };
  const values = hoja.getDataRange().getValues();
  const headers = values[0];
  const idxUsr = headers.indexOf("usuario");
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idxUsr]).trim().toLowerCase() === String(u.usuario).trim().toLowerCase()) {
      for (let c = 0; c < headers.length; c++) {
        const h = headers[c];
        if (Object.prototype.hasOwnProperty.call(u, h)) hoja.getRange(r + 1, c + 1).setValue(u[h]);
      }
      return { ok: true, message: "Usuario actualizado" };
    }
  }
  hoja.appendRow(headers.map(function(h) { return u[h] || ""; }));
  return { ok: true, message: "Usuario creado" };
}

function manejarGuardarParteCatalogo(ss, data) {
  const p = data.parte || {};
  const idParte = String(p.idParte || p.id_parte || p.codigo || "").trim();
  const nombre = String(p.nombre || p.nombre_parte || p.descripcion || "").trim();
  const activo = String(p.activo || "SI").trim().toUpperCase() === "NO" ? "NO" : "SI";
  if (!idParte || !nombre) return { ok: false, error: "Faltan idParte o nombre" };

  const hoja = ss.getSheetByName("Partes_Catalogo");
  if (!hoja) return { ok: false, error: "No existe la hoja Partes_Catalogo" };
  const values = hoja.getDataRange().getValues();
  const headers = values[0].map(function(h) { return String(h || "").trim(); });
  const idxId = headers.indexOf("idParte") !== -1 ? headers.indexOf("idParte") : headers.indexOf("id_parte");
  const idxNombre = headers.indexOf("nombre") !== -1 ? headers.indexOf("nombre") : headers.indexOf("nombre_parte");
  const idxActivo = headers.indexOf("activo");
  if (idxId === -1) return { ok: false, error: "Falta columna idParte o id_parte en Partes_Catalogo" };

  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idxId] || "").trim().toLowerCase() === idParte.toLowerCase()) {
      hoja.getRange(r + 1, idxId + 1).setValue(idParte);
      if (idxNombre !== -1) hoja.getRange(r + 1, idxNombre + 1).setValue(nombre);
      if (idxActivo !== -1) hoja.getRange(r + 1, idxActivo + 1).setValue(activo);
      return { ok: true, message: "Repuesto actualizado en catálogo", idParte: idParte };
    }
  }
  hoja.appendRow(headers.map(function(h, idx) {
    if (idx === idxId) return idParte;
    if (idx === idxNombre) return nombre;
    if (idx === idxActivo) return activo;
    return p[h] || "";
  }));
  return { ok: true, message: "Repuesto agregado al catálogo", idParte: idParte };
}

function manejarEliminarParteCatalogo(ss, data) {
  const hoja = ss.getSheetByName("Partes_Catalogo");
  if (!hoja) return { ok: false, error: "No existe la hoja Partes_Catalogo" };
  const values = hoja.getDataRange().getValues();
  const headers = values[0].map(function(h) { return String(h || "").trim(); });
  const idxId = headers.indexOf("idParte") !== -1 ? headers.indexOf("idParte") : headers.indexOf("id_parte");
  const target = String(data.idParte || data.id_parte || "").trim().toLowerCase();
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idxId] || "").trim().toLowerCase() === target) {
      hoja.deleteRow(r + 1);
      return { ok: true, message: "Repuesto eliminado del catálogo" };
    }
  }
  return { ok: false, error: "Repuesto no encontrado" };
}

function manejarAsignarRepuestoEquipo(ss, data) {
  const hoja = ss.getSheetByName("Equipo_Partes");
  if (!hoja) return { ok: false, error: "No existe la hoja Equipo_Partes" };
  const headers = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0].map(function(h) { return String(h || "").trim(); });
  const idVinculo = "VINC-" + Date.now();
  const codigo = String(data.codigo || data.codigo_equipo || "").trim();
  const idParte = String(data.idParte || data.id_parte || "").trim();
  if (!codigo || !idParte) return { ok: false, error: "Faltan código de equipo o ID de repuesto" };

  hoja.appendRow(headers.map(function(h) {
    if (h === "idVinculo" || h === "id_vinculo") return idVinculo;
    if (h === "codigo" || h === "codigo_equipo") return codigo;
    if (h === "idParte" || h === "id_parte") return idParte;
    if (h === "cantidad") return Number(data.cantidad || 1);
    if (h === "nota" || h === "detalle_ubicacion") return String(data.nota || data.detalle_ubicacion || "").trim();
    if (h === "estado_parte" || h === "estadoParte") return String(data.estado_parte || data.estadoParte || "INSTALADO").trim();
    if (h === "usuario") return String(data.usuario || "").trim();
    return data[h] || "";
  }));
  return { ok: true, message: "Repuesto asignado al equipo", idVinculo: idVinculo };
}

function manejarEditarRepuestoEquipo(ss, data) {
  const hoja = ss.getSheetByName("Equipo_Partes");
  if (!hoja) return { ok: false, error: "No existe la hoja Equipo_Partes" };
  const values = hoja.getDataRange().getValues();
  const headers = values[0].map(function(h) { return String(h || "").trim(); });
  const idxId = headers.indexOf("idVinculo") !== -1 ? headers.indexOf("idVinculo") : headers.indexOf("id_vinculo");
  const target = String(data.idVinculo || data.id_vinculo || "").trim();
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idxId] || "").trim() === target) {
      const idxCant = headers.indexOf("cantidad");
      const idxNota = headers.indexOf("nota") !== -1 ? headers.indexOf("nota") : headers.indexOf("detalle_ubicacion");
      if (idxCant !== -1) hoja.getRange(r + 1, idxCant + 1).setValue(data.cantidad);
      if (idxNota !== -1) hoja.getRange(r + 1, idxNota + 1).setValue(data.nota || data.detalle_ubicacion || "");
      return { ok: true, message: "Repuesto actualizado" };
    }
  }
  return { ok: false, error: "Vínculo no encontrado" };
}

function manejarEliminarRepuestoEquipo(ss, data) {
  const hoja = ss.getSheetByName("Equipo_Partes");
  if (!hoja) return { ok: false, error: "No existe la hoja Equipo_Partes" };
  const values = hoja.getDataRange().getValues();
  const headers = values[0].map(function(h) { return String(h || "").trim(); });
  const idxId = headers.indexOf("idVinculo") !== -1 ? headers.indexOf("idVinculo") : headers.indexOf("id_vinculo");
  const target = String(data.idVinculo || data.id_vinculo || "").trim();
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idxId] || "").trim() === target) {
      hoja.deleteRow(r + 1);
      return { ok: true, message: "Repuesto quitado del equipo" };
    }
  }
  return { ok: false, error: "Vínculo no encontrado" };
}

function manejarEnviarResumenHistorialCorreo(ss, data) {
  const usuarios = leerHojaComoObjetos_(ss, "Usuarios");
  const solicitante = String(data.solicitadoPorUsuario || "").trim().toLowerCase();
  const usr = usuarios.find(function(u) { return String(u.usuario || "").trim().toLowerCase() === solicitante; });
  const destino = (usr && usr.correo) ? String(usr.correo).trim() : "";
  if (!destino) return { ok: false, error: "El usuario no tiene correo registrado en la hoja Usuarios" };

  const registros = Array.isArray(data.registros) ? data.registros : [];
  const cuerpoLineas = registros.map(function(r, i) {
    return (i + 1) + ". " + (r.fechaServicio || "") + " - " + (r.motivoOSrvicio || "Servicio") +
      "\n   Desc: " + (r.descripcion || r.observaciones || "Sin descripción") +
      "\n   Reportado por: " + (r.usuario || "");
  });

  MailApp.sendEmail({
    to: destino,
    subject: "Historial ServMtto • " + (data.codigo || "") + " - " + (data.equipo || ""),
    body: "Resumen de historial de " + (data.codigo || "") + " (" + (data.ubicacion || "") + ")\n\n" + (cuerpoLineas.join("\n\n") || "Sin registros")
  });
  return { ok: true, message: "Resumen enviado a " + destino };
}

function leerHojaComoObjetos_(ss, nombreHoja) {
  const hoja = ss.getSheetByName(nombreHoja);
  if (!hoja) return [];
  const values = hoja.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0];
  return values.slice(1).filter(function(row) {
    return row.some(function(cell) { return String(cell || "").trim() !== ""; });
  }).map(function(row) {
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const h = String(headers[c] || "").trim();
      if (h) obj[h] = row[c];
    }
    return obj;
  });
}

function obtenerOCrearHoja_(ss, nombre, headers) {
  let hoja = ss.getSheetByName(nombre);
  if (!hoja) {
    hoja = ss.insertSheet(nombre);
    hoja.appendRow(headers);
  }
  return hoja;
}
