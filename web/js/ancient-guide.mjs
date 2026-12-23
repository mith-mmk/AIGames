// Shared 3D move-preview guide for the Ancient Games series.
// Shows soft source rings under movable pieces, bright active source/dest rings,
// and curved elevated parabolic guide arcs with arrowheads on hover.

export class MoveGuide3D {
    constructor(THREE, scene, maxSources = 12) {
        this.THREE = THREE;
        this.scene = scene;
        this.sourceMat = new THREE.MeshStandardMaterial({
            color: 0xf4d372,
            emissive: 0xa67c1e,
            emissiveIntensity: 0.75,
            roughness: 0.35,
            transparent: true,
            opacity: 0.72
        });
        this.goldMat = new THREE.MeshStandardMaterial({
            color: 0xffd966,
            emissive: 0xc28a14,
            emissiveIntensity: 0.9,
            roughness: 0.25
        });
        this.redMat = new THREE.MeshStandardMaterial({
            color: 0xe3543b,
            emissive: 0x992314,
            emissiveIntensity: 0.95,
            roughness: 0.28
        });
        this.viaMat = new THREE.MeshStandardMaterial({
            color: 0x52c4c7,
            emissive: 0x1e6f73,
            emissiveIntensity: 0.85,
            roughness: 0.3
        });

        this.sourceRings = [];
        const srcGeo = new THREE.TorusGeometry(0.36, 0.032, 8, 28);
        for (let i = 0; i < maxSources; i += 1) {
            const ring = new THREE.Mesh(srcGeo, this.sourceMat);
            ring.rotation.x = Math.PI / 2;
            ring.visible = false;
            this.scene.add(ring);
            this.sourceRings.push(ring);
        }

        const activeGeo = new THREE.TorusGeometry(0.42, 0.052, 10, 32);
        this.activeFromRing = new THREE.Mesh(activeGeo, this.viaMat);
        this.activeFromRing.rotation.x = Math.PI / 2;
        this.activeFromRing.visible = false;
        this.scene.add(this.activeFromRing);

        this.activeToRing = new THREE.Mesh(activeGeo, this.goldMat);
        this.activeToRing.rotation.x = Math.PI / 2;
        this.activeToRing.visible = false;
        this.scene.add(this.activeToRing);

        const arrowGeo = new THREE.ConeGeometry(0.13, 0.34, 12);
        this.primaryArc = new THREE.Mesh(new THREE.BufferGeometry(), this.goldMat);
        this.primaryArc.visible = false;
        this.scene.add(this.primaryArc);

        this.primaryArrow = new THREE.Mesh(arrowGeo, this.goldMat);
        this.primaryArrow.visible = false;
        this.scene.add(this.primaryArrow);

        this.secondaryArc = new THREE.Mesh(new THREE.BufferGeometry(), this.redMat);
        this.secondaryArc.visible = false;
        this.scene.add(this.secondaryArc);

        this.secondaryArrow = new THREE.Mesh(arrowGeo, this.redMat);
        this.secondaryArrow.visible = false;
        this.scene.add(this.secondaryArrow);
    }

    showMovableSources(points) {
        for (const r of this.sourceRings) r.visible = false;
        points.forEach((pt, i) => {
            if (!pt || i >= this.sourceRings.length) return;
            const ring = this.sourceRings[i];
            ring.position.set(pt.x, pt.y !== undefined ? pt.y : 0.05, pt.z);
            ring.visible = true;
        });
    }

    placeArc(arcMesh, arrowMesh, fromPt, toPt, material, arcHeight) {
        const THREE = this.THREE;
        const fy = fromPt.y !== undefined ? fromPt.y : 0.12;
        const ty = toPt.y !== undefined ? toPt.y : 0.12;
        const start = new THREE.Vector3(fromPt.x, fy, fromPt.z);
        const end = new THREE.Vector3(toPt.x, ty, toPt.z);
        const dist = start.distanceTo(end);
        const h = Math.max(0.45, Math.min(arcHeight, dist * 0.34 + 0.35));
        const mid = new THREE.Vector3(
            (start.x + end.x) / 2,
            Math.max(start.y, end.y) + h,
            (start.z + end.z) / 2
        );
        const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
        const oldGeo = arcMesh.geometry;
        arcMesh.geometry = new THREE.TubeGeometry(curve, 22, 0.045, 8, false);
        if (oldGeo) oldGeo.dispose();
        arcMesh.material = material;
        arcMesh.visible = true;

        const tipPt = curve.getPoint(0.94);
        const tangent = curve.getTangent(0.94).normalize();
        arrowMesh.position.copy(tipPt);
        arrowMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
        arrowMesh.material = material;
        arrowMesh.visible = true;
    }

    showArc(fromPt, toPt, options = {}) {
        if (!fromPt || !toPt) {
            this.clearArc();
            return;
        }
        const { color = "gold", viaPt = null, arcHeight = 1.15 } = options;
        const mat = color === "red" ? this.redMat : this.goldMat;

        this.activeFromRing.position.set(fromPt.x, (fromPt.y !== undefined ? fromPt.y : 0.06) + 0.01, fromPt.z);
        this.activeFromRing.visible = true;
        this.activeToRing.position.set(toPt.x, (toPt.y !== undefined ? toPt.y : 0.06) + 0.01, toPt.z);
        this.activeToRing.material = mat;
        this.activeToRing.visible = true;

        if (viaPt) {
            this.placeArc(this.primaryArc, this.primaryArrow, fromPt, viaPt, this.goldMat, arcHeight * 0.9);
            this.placeArc(this.secondaryArc, this.secondaryArrow, viaPt, toPt, mat, arcHeight * 1.1);
        } else {
            this.placeArc(this.primaryArc, this.primaryArrow, fromPt, toPt, mat, arcHeight);
            this.secondaryArc.visible = false;
            this.secondaryArrow.visible = false;
        }
    }

    clearArc() {
        this.activeFromRing.visible = false;
        this.activeToRing.visible = false;
        this.primaryArc.visible = false;
        this.primaryArrow.visible = false;
        this.secondaryArc.visible = false;
        this.secondaryArrow.visible = false;
    }

    clearAll() {
        for (const r of this.sourceRings) r.visible = false;
        this.clearArc();
    }

    dispose() {
        for (const m of [this.primaryArc, this.secondaryArc]) {
            if (m.geometry) m.geometry.dispose();
        }
    }
}
