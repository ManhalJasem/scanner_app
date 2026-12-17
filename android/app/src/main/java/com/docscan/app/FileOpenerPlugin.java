package com.docscan.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

@CapacitorPlugin(name = "FileOpener")
public class FileOpenerPlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        String fileUriStr = call.getString("uri");
        String mimeType = call.getString("mimeType", "*/*");

        if (fileUriStr == null || fileUriStr.isEmpty()) {
            call.reject("Missing file uri");
            return;
        }

        try {
            Uri parsed = Uri.parse(fileUriStr);
            Uri contentUri;

            if ("file".equalsIgnoreCase(parsed.getScheme()) && parsed.getPath() != null) {
                File file = new File(parsed.getPath());
                contentUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    file
                );
            } else {
                contentUri = parsed;
            }

            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(contentUri, mimeType);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            try {
                getActivity().startActivity(intent);
            } catch (ActivityNotFoundException ex) {
                getActivity().startActivity(Intent.createChooser(intent, "Open file"));
            }

            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open file: " + e.getMessage(), e);
        }
    }
}
