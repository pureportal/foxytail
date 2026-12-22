use pureportal_api::mcp::UNTRUSTED_DESCRIPTION;
use serde_json::Value;
use utoipa::PartialSchema;
use utoipa::openapi::RefOr;
use utoipa::openapi::schema::{
    AdditionalProperties, Array, ArrayBuilder, Object, ObjectBuilder, Schema, SchemaType, Type,
};

pub(crate) struct Binary;

impl utoipa::PartialSchema for Binary {
    fn schema() -> RefOr<Schema> {
        ObjectBuilder::new()
            .schema_type(Type::String)
            .content_media_type("application/octet-stream")
            .into()
    }
}

impl utoipa::ToSchema for Binary {}

pub(crate) fn closed_variants<T: utoipa::PartialSchema>() -> RefOr<Schema> {
    let mut schema = T::schema();
    if let RefOr::T(Schema::OneOf(variants)) = &mut schema {
        for variant in &mut variants.items {
            if let RefOr::T(Schema::Object(object)) = variant {
                object.additional_properties =
                    Some(Box::new(AdditionalProperties::FreeForm(false)));
            }
        }
    }
    schema
}

pub(crate) fn untrusted_text() -> Object {
    untrusted(ObjectBuilder::new().schema_type(Type::String))
}

pub(crate) fn untrusted_optional_text() -> Object {
    untrusted(nullable_text())
}

pub(crate) fn untrusted_optional_text_with_default() -> Object {
    untrusted(nullable_text().default(Some(Value::Null)))
}

fn nullable_text() -> ObjectBuilder {
    ObjectBuilder::new().schema_type(SchemaType::from_iter([Type::String, Type::Null]))
}

pub(crate) fn untrusted_fields() -> Object {
    untrusted(
        ObjectBuilder::new()
            .property_names(Some(ObjectBuilder::new().schema_type(Type::String)))
            .additional_properties(Some(Value::schema())),
    )
}

fn untrusted(schema: ObjectBuilder) -> Object {
    schema.description(Some(UNTRUSTED_DESCRIPTION)).build()
}

pub(crate) fn languages() -> Array {
    strings(20, 35)
}

pub(crate) fn labels() -> Array {
    strings(100, 200)
}

fn strings(max_items: usize, max_length: usize) -> Array {
    ArrayBuilder::new()
        .items(
            ObjectBuilder::new()
                .schema_type(Type::String)
                .max_length(Some(max_length)),
        )
        .max_items(Some(max_items))
        .build()
}
