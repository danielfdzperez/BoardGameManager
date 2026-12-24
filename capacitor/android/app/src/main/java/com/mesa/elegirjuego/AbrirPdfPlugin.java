package com.mesa.elegirjuego;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import androidx.core.content.FileProvider;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

/** Abre un PDF propio de la app con el visor de PDF instalado en el móvil. */
@CapacitorPlugin(name = "AbrirPdf")
public class AbrirPdfPlugin extends Plugin {

    @PluginMethod
    public void abrir(PluginCall call) {
        String fileUri = call.getString("uri");
        if (fileUri == null) {
            call.reject("Falta la uri");
            return;
        }
        File pdfFile = new File(Uri.parse(fileUri).getPath());
        Uri contentUri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", pdfFile);
        Intent viewIntent = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(contentUri, "application/pdf")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            getActivity().startActivity(viewIntent);
            call.resolve();
        } catch (ActivityNotFoundException exception) {
            call.reject("No hay visor de PDF", "SIN_VISOR");
        }
    }
}
