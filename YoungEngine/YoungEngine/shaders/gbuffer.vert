#version 450

layout(set = 0, binding = 0) uniform CameraUniformBuffer {
    mat4 view;
    mat4 proj;
    vec3 position;
} camera;

layout(push_constant) uniform ModelPushConstant {
    mat4 model;
} pc;

layout(location = 0) in vec3 inPosition;
layout(location = 3) in vec3 inNormal;

layout(location = 0) out vec3 viewPos;
layout(location = 1) out vec3 viewNormal;

invariant gl_Position;

void main() {

    mat4 modelView = camera.view * pc.model;

    vec4 vPos = modelView * vec4(inPosition, 1.0);
    viewPos = vPos.xyz;

    //Transforming normals with inverse transpose
    //TODO: look into moving this into a push constant since it the same for every vertex
    mat3 normalMatrix = transpose(inverse(mat3(modelView)));
    viewNormal = normalMatrix * inNormal;

    gl_Position = camera.proj * vPos;
}