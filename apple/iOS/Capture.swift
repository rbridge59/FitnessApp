import SwiftUI
import VisionKit
import UIKit

/// Live barcode scanner (VisionKit). Calls `onCode` once with the first barcode it reads.
struct BarcodeScanner: UIViewControllerRepresentable {
    var onCode: (String) -> Void

    @MainActor static var isAvailable: Bool { DataScannerViewController.isSupported && DataScannerViewController.isAvailable }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let vc = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.ean13, .ean8, .upce, .code128])],
                                           qualityLevel: .balanced, recognizesMultipleItems: false,
                                           isHighFrameRateTrackingEnabled: false, isHighlightingEnabled: true)
        vc.delegate = context.coordinator
        try? vc.startScanning()
        return vc
    }
    func updateUIViewController(_ vc: DataScannerViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(onCode: onCode) }

    @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onCode: (String) -> Void
        var done = false
        init(onCode: @escaping (String) -> Void) { self.onCode = onCode }
        func dataScanner(_ s: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            guard !done else { return }
            for case let .barcode(b) in items {
                if let v = b.payloadStringValue, v.count >= 8 {
                    done = true
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    s.stopScanning()
                    onCode(v)
                    return
                }
            }
        }
    }
}

/// Sheet with the scanner plus a typed fallback.
struct ScanSheet: View {
    var onCode: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                if BarcodeScanner.isAvailable {
                    BarcodeScanner { code in dismiss(); onCode(code) }
                        .clipShape(RoundedRectangle(cornerRadius: 20))
                        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Theme.energy.opacity(0.6), lineWidth: 2))
                } else {
                    ContentUnavailableView("Camera scanning unavailable", systemImage: "barcode.viewfinder", description: Text("Type the barcode number instead."))
                }
                HStack {
                    TextField("Or type the barcode", text: $typed).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
                    Button("Look up") { dismiss(); onCode(typed) }.buttonStyle(.borderedProminent).disabled(typed.count < 8)
                }
            }
            .padding()
            .navigationTitle("Scan a barcode")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }
}

/// Take a photo with the camera.
struct CameraPicker: UIViewControllerRepresentable {
    var onImage: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let p = UIImagePickerController()
        p.sourceType = UIImagePickerController.isSourceTypeAvailable(.camera) ? .camera : .photoLibrary
        p.delegate = context.coordinator
        return p
    }
    func updateUIViewController(_ vc: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ p: CameraPicker) { parent = p }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let img = info[.originalImage] as? UIImage { parent.onImage(img) }
            parent.dismiss()
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}

extension UIImage {
    /// Shrink and JPEG-encode for upload (phones take 12+ MP photos).
    func uploadBase64(max side: CGFloat = 1280) -> String? {
        let k = min(1, side / Swift.max(size.width, size.height))
        let target = CGSize(width: size.width * k, height: size.height * k)
        let img = UIGraphicsImageRenderer(size: target).image { _ in draw(in: CGRect(origin: .zero, size: target)) }
        return img.jpegData(compressionQuality: 0.82)?.base64EncodedString()
    }
}
