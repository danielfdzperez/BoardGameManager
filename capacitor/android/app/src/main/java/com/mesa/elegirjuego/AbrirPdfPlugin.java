package com.mesa.elegirjuego;

import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Abre un PDF de la app en su propia pantalla de lectura ({@link PdfViewerActivity}). */
@CapacitorPlugin(name = "AbrirPdf")
public class AbrirPdfPlugin extends Plugin {

    @PluginMethod
    public void abrir(PluginCall call) {
        String fileUri = call.getString("uri");
        if (fileUri == null) {
            call.reject("Falta la uri");
            return;
        }
        Intent viewerIntent = new Intent(getContext(), PdfViewerActivity.class)
                .putExtra(PdfViewerActivity.EXTRA_PATH, Uri.parse(fileUri).getPath())
                .putExtra(PdfViewerActivity.EXTRA_TITLE, call.getString("titulo", ""))
                .putExtra(PdfViewerActivity.EXTRA_CLOSE_LABEL, call.getString("cerrar", ""))
                .putExtra(PdfViewerActivity.EXTRA_ERROR_MESSAGE, call.getString("error", ""));
        getActivity().startActivity(viewerIntent);
        call.resolve();
    }
}
