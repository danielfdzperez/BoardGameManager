package com.mesa.elegirjuego;

import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import java.io.File;
import java.io.IOException;

/** Pantalla propia para leer un PDF con el PdfRenderer de Android. Los textos llegan traducidos desde la web. */
public class PdfViewerActivity extends AppCompatActivity {

    static final String EXTRA_PATH = "path";
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_CLOSE_LABEL = "closeLabel";
    static final String EXTRA_ERROR_MESSAGE = "errorMessage";

    private PdfPagesView pagesView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        PdfRenderer renderer = null;
        try {
            ParcelFileDescriptor descriptor = ParcelFileDescriptor.open(
                    new File(getIntent().getStringExtra(EXTRA_PATH)), ParcelFileDescriptor.MODE_READ_ONLY);
            renderer = new PdfRenderer(descriptor);
            pagesView = new PdfPagesView(this, renderer);
        } catch (IOException | RuntimeException exception) {
            // Archivo dañado o protegido con contraseña.
            if (renderer != null) renderer.close();
            Toast.makeText(this, getIntent().getStringExtra(EXTRA_ERROR_MESSAGE), Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        int padding = Math.round(8 * getResources().getDisplayMetrics().density);
        int backgroundColor = ContextCompat.getColor(this, R.color.fondoApp);

        TextView title = new TextView(this);
        title.setText(getIntent().getStringExtra(EXTRA_TITLE));
        title.setTextColor(Color.WHITE);
        title.setTextSize(18);
        title.setSingleLine(true);
        title.setPadding(padding, 0, padding, 0);

        Button closeButton = new Button(this);
        closeButton.setText("✕");
        closeButton.setContentDescription(getIntent().getStringExtra(EXTRA_CLOSE_LABEL));
        closeButton.setTextColor(Color.WHITE);
        closeButton.setTextSize(20);
        closeButton.setBackgroundColor(Color.TRANSPARENT);
        closeButton.setOnClickListener(view -> finish());

        LinearLayout topBar = new LinearLayout(this);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(padding, padding, padding, padding);
        topBar.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        topBar.addView(closeButton);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(backgroundColor);
        root.addView(topBar);
        root.addView(pagesView, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);

        // Android 15 dibuja de borde a borde: se deja libre el hueco de las barras y de la cámara.
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    @Override
    protected void onDestroy() {
        if (pagesView != null) pagesView.release();
        super.onDestroy();
    }
}
