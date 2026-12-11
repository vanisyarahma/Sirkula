/**
 * SirkulaPhotoManager
 * Komponen reusable untuk mengelola daftar foto (lama + baru),
 * drag-and-drop urutan, indikator nomor (1, 2, 3...), label Foto Utama,
 * tombol Jadikan Foto Utama, serta tambah & hapus foto.
 */
(function (global) {
  function createPhotoManager(options) {
    const containerEl = options.containerEl;
    const fileInputEl = options.fileInputEl;
    const maxPhotos = options.maxPhotos || 4;
    const escapeHtml = (global.Sirkula && global.Sirkula.escapeHtml) || ((s) => String(s ?? ''));

    let items = []; // { key, kind: 'existing'|'new', image_id?, file?, url }
    let deletedExistingIds = new Set();
    let dragFromIdx = null;

    function setExistingImages(dbImages) {
      items = (dbImages || []).map((img) => ({
        key: `existing-${img.image_id}`,
        kind: 'existing',
        image_id: img.image_id,
        url: img.image_url,
      }));
      deletedExistingIds = new Set();
      if (fileInputEl) fileInputEl.value = '';
      render();
    }

    function addFiles(fileList) {
      const incoming = Array.from(fileList || []);
      for (const file of incoming) {
        if (items.length >= maxPhotos) break;
        const allowed = ['image/jpeg', 'image/png', 'image/webp'];
        if (!allowed.includes(file.type)) continue;
        const previewUrl = URL.createObjectURL(file);
        items.push({
          key: `new-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          kind: 'new',
          file,
          url: previewUrl,
        });
      }
      if (fileInputEl) fileInputEl.value = '';
      render();
    }

    function moveItem(fromIdx, toIdx) {
      if (fromIdx === null || fromIdx === toIdx) return;
      if (fromIdx < 0 || fromIdx >= items.length || toIdx < 0 || toIdx >= items.length) return;
      const [moved] = items.splice(fromIdx, 1);
      items.splice(toIdx, 0, moved);
      render();
    }

    function makePrimary(idx) {
      if (idx <= 0 || idx >= items.length) return;
      moveItem(idx, 0);
    }

    function removeItem(idx) {
      const target = items[idx];
      if (!target) return;
      if (target.kind === 'existing') {
        deletedExistingIds.add(target.image_id);
      } else if (target.url && target.url.startsWith('blob:')) {
        URL.revokeObjectURL(target.url);
      }
      items.splice(idx, 1);
      render();
    }

    function render() {
      if (!containerEl) return;
      if (items.length === 0) {
        containerEl.innerHTML =
          '<p class="text-body-md text-muted" style="grid-column:1/-1;">Belum ada foto dipilih. Tambahkan foto agar postingan lebih jelas.</p>';
        return;
      }

      containerEl.innerHTML = items
        .map((item, idx) => {
          const isPrimary = idx === 0;
          return `
            <div class="photo-sort-card ${isPrimary ? 'photo-sort-card-primary' : ''}" draggable="true" data-idx="${idx}">
              <div class="photo-sort-media">
                <img src="${escapeHtml(item.url)}" alt="Foto urutan ${idx + 1}">
                <span class="photo-sort-num">${idx + 1}</span>
                ${isPrimary ? '<span class="photo-sort-cover">Foto Utama</span>' : ''}
              </div>
              <div class="photo-sort-actions">
                ${!isPrimary
                  ? `<button type="button" class="btn btn-outline btn-sm js-pm-primary" data-idx="${idx}" style="font-size:11px;padding:4px 8px;">Jadikan Foto Utama</button>`
                  : '<span class="text-label-md" style="color:var(--color-primary);font-size:11px;">Urutan #1 (Cover)</span>'}
                <button type="button" class="btn btn-danger-outline btn-sm js-pm-remove" data-idx="${idx}" style="font-size:11px;padding:4px 8px;">Hapus</button>
              </div>
            </div>
          `;
        })
        .join('');
    }

    if (containerEl) {
      containerEl.addEventListener('click', (e) => {
        const primBtn = e.target.closest('.js-pm-primary');
        if (primBtn) {
          makePrimary(Number(primBtn.getAttribute('data-idx')));
          return;
        }
        const remBtn = e.target.closest('.js-pm-remove');
        if (remBtn) {
          removeItem(Number(remBtn.getAttribute('data-idx')));
        }
      });

      containerEl.addEventListener('dragstart', (e) => {
        const card = e.target.closest('.photo-sort-card');
        if (!card) return;
        dragFromIdx = Number(card.getAttribute('data-idx'));
        card.classList.add('photo-sort-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(dragFromIdx));
        }
      });

      containerEl.addEventListener('dragend', (e) => {
        const card = e.target.closest('.photo-sort-card');
        if (card) card.classList.remove('photo-sort-dragging');
        dragFromIdx = null;
      });

      containerEl.addEventListener('dragover', (e) => {
        const card = e.target.closest('.photo-sort-card');
        if (!card) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      });

      containerEl.addEventListener('drop', (e) => {
        const card = e.target.closest('.photo-sort-card');
        if (!card) return;
        e.preventDefault();
        const toIdx = Number(card.getAttribute('data-idx'));
        const fromIdx =
          dragFromIdx !== null
            ? dragFromIdx
            : Number((e.dataTransfer && e.dataTransfer.getData('text/plain')) || -1);
        dragFromIdx = null;
        if (!Number.isNaN(fromIdx) && fromIdx >= 0) {
          moveItem(fromIdx, toIdx);
        }
      });
    }

    if (fileInputEl) {
      fileInputEl.addEventListener('change', () => {
        addFiles(fileInputEl.files);
      });
    }

    function appendToFormData(fd) {
      const orderPayload = [];
      let fileIdx = 0;

      for (const item of items) {
        if (item.kind === 'existing') {
          orderPayload.push({ kind: 'existing', image_id: item.image_id });
        } else if (item.kind === 'new' && item.file) {
          fd.append('images', item.file);
          orderPayload.push({ kind: 'new', file_index: fileIdx });
          fileIdx += 1;
        }
      }

      if (deletedExistingIds.size > 0) {
        fd.append('delete_image_ids', JSON.stringify(Array.from(deletedExistingIds)));
      }
      fd.append('image_order', JSON.stringify(orderPayload));
    }

    return {
      setExistingImages,
      addFiles,
      appendToFormData,
      getItems: () => items.slice(),
      clear: () => setExistingImages([]),
    };
  }

  global.SirkulaPhotoManager = { createPhotoManager };
})(window);
